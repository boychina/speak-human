"""Reproduce the DOCX-to-Reader evidence experiment using synthetic input."""

import argparse
import json
import subprocess
import sys
from pathlib import Path
from tempfile import TemporaryDirectory
from zipfile import ZipFile


ROOT = Path(__file__).resolve().parents[2]
WORD = "http://schemas.openxmlformats.org/wordprocessingml/2006/main"


def make_fixture(path, include_notes=True):
    document = f"""<w:document xmlns:w="{WORD}"><w:body>
      <w:p><w:pPr><w:pStyle w:val="Heading1"/></w:pPr><w:r><w:t>Pilot dispatch rules</w:t></w:r></w:p>
      <w:p><w:r><w:t>The pilot lasts two business days.</w:t></w:r></w:p>
      <w:tbl>
        <w:tr><w:tc><w:p><w:r><w:t>Lane</w:t></w:r></w:p></w:tc>
          <w:tc><w:p><w:r><w:t>Time</w:t></w:r></w:p></w:tc>
          <w:tc><w:p><w:r><w:t>Owner</w:t></w:r></w:p></w:tc></w:tr>
        <w:tr><w:tc><w:p><w:r><w:t>Standard</w:t></w:r></w:p></w:tc>
          <w:tc><w:p><w:r><w:t>17:00 UTC</w:t></w:r></w:p></w:tc>
          <w:tc><w:p><w:r><w:t>Duty lead</w:t></w:r></w:p></w:tc></w:tr>
        <w:tr><w:tc><w:p><w:r><w:t>Escalation</w:t></w:r></w:p></w:tc>
          <w:tc><w:tcPr><w:gridSpan w:val="2"/></w:tcPr>
            <w:p><w:r><w:t>Late changes require supervisor approval.</w:t></w:r></w:p>
          </w:tc></w:tr>
      </w:tbl>
      <w:p><w:r><w:t>Review the Saturday exception.</w:t></w:r>
        <w:r><w:footnoteReference w:id="4"/></w:r></w:p>
      <w:p><w:r><w:drawing/></w:r></w:p>
    </w:body></w:document>"""
    notes = f"""<w:footnotes xmlns:w="{WORD}">
      <w:footnote w:type="separator" w:id="-1"><w:p><w:r><w:separator/></w:r></w:p></w:footnote>
      <w:footnote w:id="4"><w:p><w:r><w:t>Only the West team may process a Saturday exception.</w:t></w:r></w:p></w:footnote>
    </w:footnotes>"""
    types = """<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types">
      <Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/>
      <Override PartName="/word/document.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.document.main+xml"/>
      <Override PartName="/word/footnotes.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.footnotes+xml"/>
    </Types>"""
    rels = "http://schemas.openxmlformats.org/package/2006/relationships"
    office = "http://schemas.openxmlformats.org/officeDocument/2006/relationships"
    with ZipFile(path, "w") as package:
        package.writestr("[Content_Types].xml", types)
        package.writestr("_rels/.rels", f'<Relationships xmlns="{rels}"><Relationship Id="rId1" Type="{office}/officeDocument" Target="word/document.xml"/></Relationships>')
        package.writestr("word/_rels/document.xml.rels", f'<Relationships xmlns="{rels}"><Relationship Id="rId1" Type="{office}/footnotes" Target="footnotes.xml"/></Relationships>')
        package.writestr("word/document.xml", document)
        if include_notes:
            package.writestr("word/footnotes.xml", notes)


def verify(folder, fixture=None):
    if fixture is None:
        fixture = folder / "rules.docx"
        make_fixture(fixture)
    projection = folder / "projection"
    subprocess.run([sys.executable, str(Path(__file__).with_name("probe.py")), str(fixture), str(projection)], check=True)
    manifest = json.loads((projection / "locations.json").read_text(encoding="utf-8"))
    lines = (projection / "source.txt").read_text(encoding="utf-8").splitlines()
    assert manifest["coverage"] == "partial"
    assert any(warning["kind"] == "drawing" for warning in manifest["warnings"])
    assert lines[0] == "Pilot dispatch rules"
    assert manifest["blocks"][0]["level"] == 1

    def block_for(text):
        return next(block for block in manifest["blocks"] if lines[block["line"] - 1] == text)

    duration = block_for("The pilot lasts two business days.")
    approval = block_for("Late changes require supervisor approval.")
    marker = block_for("Review the Saturday exception.")
    note = block_for("Only the West team may process a Saturday exception.")
    assert (approval["table"], approval["row"], approval["column"], approval["columnSpan"]) == (1, 3, 2, 2)
    assert marker["footnotes"] == [note["noteId"]] and note["referencedBy"] == [marker["line"]]
    assert duration["line"] < approval["line"] < marker["line"] < note["line"]

    model = {
        "version": 2, "documentType": "technical-design", "language": "en", "mode": "brief",
        "title": "Pilot dispatch rules", "source": {
            "name": fixture.name, "coverage": "partial",
            "note": "Drawing content was not extracted and cannot be verified.",
        },
        "reader": {"role": "operator", "goal": "Confirm the pilot exceptions."},
        "overview": claim("duration", duration["line"], lines),
        "keyPoints": [claim("approval", approval["line"], lines), claim("saturday", note["line"], lines)],
        "actions": [], "risks": [], "questions": [], "details": [], "diagrams": [], "decisions": [], "conflicts": [],
        "audit": {
            "status": "needs-review", "notes": ["Verify the drawing in Word."],
            "semantic": {
                "checks": {"fidelity": "pass", "redundancy": "pass", "coverage": "unresolved",
                           "visuals": "not-applicable", "decisions": "not-applicable"},
                "findings": [{"check": "coverage", "path": "sourceText", "reason": "Drawing omitted.",
                              "repair": "Check the original drawing."}],
            },
        },
        "anchors": [
            {"id": key, "location": block["location"], "startLine": block["line"], "endLine": block["line"],
             "quote": lines[block["line"] - 1]}
            for key, block in [("duration", duration), ("approval", approval), ("saturday", note)]
        ],
    }
    model_file = folder / "model.json"
    model_file.write_text(json.dumps(model), encoding="utf-8")
    args = ["node", "scripts/render.mjs", str(model_file), "--source", str(projection / "source.txt")]
    subprocess.run([*args, "--check"], cwd=ROOT, check=True)
    subprocess.run([*args, "--out", str(folder / "report")], cwd=ROOT, check=True)
    evidence = (folder / "report" / "evidence.md").read_text(encoding="utf-8")
    assert "Table 1, row 3, column 2" in evidence and note["location"] in evidence

    incomplete = folder / "unavailable-note.docx"
    make_fixture(incomplete, include_notes=False)
    missing = folder / "unavailable-note"
    subprocess.run([sys.executable, str(Path(__file__).with_name("probe.py")), str(incomplete), str(missing)], check=True)
    omissions = json.loads((missing / "locations.json").read_text(encoding="utf-8"))
    assert omissions["coverage"] == "partial"
    assert any(warning["kind"] == "missing-footnote" for warning in omissions["warnings"])
    assert "Only the West team" not in (missing / "source.txt").read_text(encoding="utf-8")
    print("Word paragraph, merged cell, footnote, omissions and Reader evidence verified.")


def claim(key, line, lines):
    return {"id": key, "kind": "stated", "status": "fact", "priority": "P0",
            "text": lines[line - 1], "refs": [key]}


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("output", type=Path, nargs="?")
    parser.add_argument("--fixture", type=Path)
    args = parser.parse_args()
    if args.output:
        target = args.output.resolve()
        target.mkdir()
        verify(target, args.fixture)
    else:
        with TemporaryDirectory() as tmp:
            verify(Path(tmp), args.fixture)
