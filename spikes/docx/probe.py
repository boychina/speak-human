"""Technical probe for tracing DOCX text to Reader evidence."""

import argparse
import json
import re
import xml.etree.ElementTree as ET
from pathlib import Path
from zipfile import BadZipFile, ZipFile


NS = "{http://schemas.openxmlformats.org/wordprocessingml/2006/main}"
BODY = "word/document.xml"
FOOTNOTES = "word/footnotes.xml"
MAX_PACKAGE = 16 * 1024 * 1024
MAX_XML = 8 * 1024 * 1024
SKIP_TEXT = {NS + tag for tag in ("drawing", "pict", "object", "txbxContent", "del", "moveFrom")}
KNOWN_GAPS = {
    "drawing": "embedded graphic is not transcribed",
    "pict": "legacy picture is not transcribed",
    "object": "embedded object is not transcribed",
    "altChunk": "external content is not opened",
    "endnoteReference": "endnote is not extracted",
    "ins": "tracked insertion requires review",
    "del": "tracked deletion requires review",
    "moveFrom": "tracked move requires review",
    "moveTo": "tracked move requires review",
    "vMerge": "vertical merge has no resolved row span",
}


def read_part(archive, name):
    info = archive.getinfo(name)
    if info.file_size > MAX_XML:
        raise ValueError(f"{name} exceeds the 8 MiB XML limit")
    with archive.open(info) as stream:
        data = stream.read(MAX_XML + 1)
    if len(data) > MAX_XML:
        raise ValueError(f"{name} exceeds the 8 MiB XML limit")
    text = data.decode("utf-8-sig")
    if re.search(r"<!DOCTYPE|<!ENTITY", text, re.IGNORECASE):
        raise ValueError(f"{name} has unsupported XML declarations")
    return ET.fromstring(text)


def paragraph_text(paragraph):
    parts = []
    pending = [paragraph]
    while pending:
        node = pending.pop()
        if node.tag in SKIP_TEXT:
            continue
        if node.tag == NS + "t":
            parts.append(node.text or "")
        elif node.tag in {NS + "tab", NS + "br", NS + "cr"}:
            parts.append(" ")
        pending.extend(reversed(node))
    return re.sub(r"[\r\n\t]+", " ", "".join(parts)).strip()


def grid_value(element, route, default):
    field = element.find(route)
    return default if field is None else int(field.get(NS + "val", str(default)))


def project(path):
    if not path.is_file() or path.stat().st_size > MAX_PACKAGE:
        raise ValueError("expected a regular DOCX file up to 16 MiB")

    lines, blocks = [], []
    warnings = {}
    referenced = {}

    def warn(part, kind, message):
        warnings[part, kind] = {"part": part, "kind": kind, "message": message}

    def find_gaps(element, part):
        for node in element.iter():
            kind = node.tag.removeprefix(NS)
            if kind in KNOWN_GAPS:
                warn(part, kind, KNOWN_GAPS[kind])

    def emit(paragraphs, *, kind, part, location, **coordinates):
        text = " ".join(filter(None, map(paragraph_text, paragraphs)))
        footnotes = list(dict.fromkeys(
            element.get(NS + "id", "")
            for paragraph in paragraphs for element in paragraph.iter(NS + "footnoteReference")
        )) if kind != "footnote" else []
        for note_id in footnotes:
            referenced.setdefault(note_id, [])
        if not text:
            return
        line = len(lines) + 1
        lines.append(text)
        blocks.append({"line": line, "kind": kind, "part": part, "location": location, **coordinates})
        if footnotes:
            blocks[-1]["footnotes"] = footnotes
            for note_id in footnotes:
                referenced[note_id].append(line)

    with ZipFile(path) as archive:
        names = archive.namelist()
        if len(names) != len(set(names)):
            raise ValueError("duplicate package entries")
        body = read_part(archive, BODY).find(NS + "body")
        if body is None:
            raise ValueError("expected a Word document body")
        find_gaps(body, BODY)
        for part in sorted(names):
            if re.fullmatch(r"word/(header|footer)[0-9]+\.xml", part):
                warn(part, "page-accessory", "header or footer is not extracted")

        table = 0
        for index, block in enumerate(body, 1):
            if block.tag == NS + "p":
                style = block.find(f"{NS}pPr/{NS}pStyle")
                match = re.fullmatch("Heading([1-9])", style.get(NS + "val", "")) if style is not None else None
                kind = "heading" if match else "paragraph"
                coordinates = {"level": int(match[1])} if match else {}
                emit([block], kind=kind, part=BODY, location=f"Body block {index}",
                     block=index, **coordinates)
            elif block.tag == NS + "tbl":
                table += 1
                for row, tr in enumerate(block.findall(NS + "tr"), 1):
                    column = 1 + grid_value(tr, f"{NS}trPr/{NS}gridBefore", 0)
                    for cell in tr.findall(NS + "tc"):
                        if cell.find(NS + "tbl") is not None:
                            warn(BODY, "nested-table", "nested table is not extracted")
                        span = grid_value(cell, f"{NS}tcPr/{NS}gridSpan", 1)
                        if span < 1 or column < 1:
                            raise ValueError("invalid Word table grid")
                        emit(cell.findall(NS + "p"), kind="table-cell", part=BODY,
                             location=f"Table {table}, row {row}, column {column}", block=index,
                             table=table, row=row, column=column, columnSpan=span)
                        column += span
            elif block.tag != NS + "sectPr":
                warn(BODY, "unsupported-body-block", "one or more body blocks were skipped")

        if referenced:
            if FOOTNOTES in names:
                notes = read_part(archive, FOOTNOTES)
                find_gaps(notes, FOOTNOTES)
                if any(notes.iter(NS + "footnoteReference")):
                    warn(FOOTNOTES, "nested-note-reference", "footnotes contain another reference requiring review")
                by_id = {note.get(NS + "id"): note for note in notes.findall(NS + "footnote")}
            else:
                by_id = {}
            for note_id, refs in referenced.items():
                note = by_id.get(note_id)
                if note is None:
                    warn(FOOTNOTES, "missing-footnote", "one or more referenced footnotes were unavailable")
                else:
                    emit(note.findall(NS + "p"), kind="footnote", part=FOOTNOTES,
                         location=f"Footnote {note_id}", noteId=note_id, referencedBy=refs)

    return "\n".join(lines) + "\n", {
        "schemaVersion": 1, "document": path.name, "locationType": "logical-line",
        "coverage": "partial" if warnings else "text-extracted",
        "blocks": blocks, "warnings": list(warnings.values()),
    }


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("input", type=Path)
    parser.add_argument("output", type=Path)
    args = parser.parse_args()
    try:
        source, locations = project(args.input)
        args.output.mkdir()
        (args.output / "source.txt").write_text(source, encoding="utf-8")
        (args.output / "locations.json").write_text(
            json.dumps(locations, ensure_ascii=False, indent=2) + "\n", encoding="utf-8")
    except (OSError, ValueError, KeyError, ET.ParseError, BadZipFile, RuntimeError) as error:
        parser.exit(1, f"{error}\n")


if __name__ == "__main__":
    main()
