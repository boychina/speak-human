"""Verify source locations for a deliberately constrained synthetic PDF."""

import argparse
import json
from pathlib import Path
import subprocess
from tempfile import TemporaryDirectory

import pdfplumber
from PIL import Image, ImageDraw
from reportlab.lib.pagesizes import letter
from reportlab.lib.utils import ImageReader
from reportlab.pdfgen import canvas


ROOT = Path(__file__).resolve().parents[2]
LEFT = ["Regular dispatch", "West store orders close at 17:00.", "Regular dispatch allows up to 20 parcels."]
RIGHT = ["Saturday exception", "Only West store orders ship on Saturday.", "A supervisor must approve Saturday dispatch."]
IMAGE_TEXT = "Amendment: the holiday schedule is shown only in this image."


def make_pdf(path):
    pdf = canvas.Canvas(str(path), pagesize=letter, invariant=True)
    for index, (left, right) in enumerate(zip(LEFT, RIGHT)):
        y = 710 - 28 * index
        pdf.setFont("Helvetica-Bold" if index == 0 else "Helvetica", 12)
        pdf.drawString(42, y, left)
        pdf.drawString(328, y, right)
    pdf.showPage()
    image = Image.new("RGB", (960, 180), "white")
    ImageDraw.Draw(image).text((25, 55), IMAGE_TEXT, fill="black", font_size=20)
    pdf.drawImage(ImageReader(image), 42, 675, width=528, height=99)
    pdf.showPage()
    pdf.save()


def project(pdf_path, column_boundaries):
    lines, blocks, warnings = [], [], []
    with pdfplumber.open(pdf_path) as document:
        for page in document.pages:
            page_number = page.page_number
            if page.images:
                kind = "images-not-extracted" if page.chars else "image-only-page"
                warnings.append({"page": page_number, "kind": kind})
            elif not page.chars:
                warnings.append({"page": page_number, "kind": "no-readable-text"})
            if not page.chars:
                continue
            columns = column_boundaries.get(page_number)
            if not columns:
                warnings.append({"page": page_number, "kind": "reading-order-unresolved"})
                continue
            for column, (left, right) in columns:
                area = page.crop((left, 0, right, page.height))
                for line in area.extract_text_lines(return_chars=False):
                    lines.append(line["text"])
                    blocks.append({
                        "line": len(lines), "page": page_number, "column": column,
                        "location": f"PDF page {page_number}, {column} column",
                        "bbox": [line[key] for key in ("x0", "top", "x1", "bottom")],
                    })
    return lines, {
        "schemaVersion": 1, "document": pdf_path.name, "locationType": "page-region",
        "coverage": "partial" if warnings else "text-extracted", "blocks": blocks, "warnings": warnings,
    }


def reader_model(lines, locations):
    anchors, claims = [], []
    for identifier, index in [("weekday-cutoff", 1), ("saturday-approval", 5)]:
        block = locations["blocks"][index]
        anchors.append({
            "id": identifier, "location": block["location"], "startLine": block["line"],
            "endLine": block["line"], "quote": lines[index],
        })
        claims.append({"id": identifier, "text": lines[index], "kind": "stated",
                       "priority": "P0", "status": "fact", "refs": [identifier]})
    return {
        "version": 2, "documentType": "technical-design", "language": "en", "title": "Dispatch rules",
        "source": {
            "name": locations["document"], "coverage": "partial",
            "note": "Page 2 is image-only. Its contents could not be verified.",
        },
        "reader": {"role": "Operator", "goal": "Confirm the dispatch cutoff and approval requirement."},
        "overview": claims[0], "keyPoints": [claims[1]], "actions": [], "risks": [], "questions": [],
        "details": [], "diagrams": [], "decisions": [], "conflicts": [], "anchors": anchors,
        "audit": {
            "status": "needs-review", "notes": ["Review the image on PDF page 2."],
            "semantic": {
                "checks": {"fidelity": "pass", "redundancy": "pass", "coverage": "unresolved",
                           "visuals": "not-applicable", "decisions": "not-applicable"},
                "findings": [{"check": "coverage", "path": "sourceText",
                              "reason": "The source includes an image-only page.", "repair": "Review page 2."}],
            },
        },
    }


def verify(output):
    pdf = output / "dispatch.pdf"
    make_pdf(pdf)
    with pdfplumber.open(pdf) as document:
        naive = document.pages[0].extract_text()
        assert naive.index(RIGHT[0]) < naive.index(LEFT[1]), naive

    lines, locations = project(pdf, {1: [("left", (0, 300)), ("right", (300, 612))]})
    assert lines == LEFT + RIGHT, lines
    assert locations["coverage"] == "partial"
    assert locations["warnings"] == [{"page": 2, "kind": "image-only-page"}]
    unplaced, missing = project(pdf, {})
    assert not unplaced
    assert missing["warnings"] == [
        {"page": 1, "kind": "reading-order-unresolved"},
        {"page": 2, "kind": "image-only-page"},
    ]
    with pdfplumber.open(pdf) as document:
        for block, text in zip(locations["blocks"], lines):
            page = document.pages[block["page"] - 1]
            assert page.crop(block["bbox"]).extract_text() == text, block

    source = output / "source.txt"
    source.write_text("\n".join(lines) + "\n", encoding="utf-8")
    (output / "locations.json").write_text(json.dumps(locations, indent=2) + "\n", encoding="utf-8")
    model = output / "model.json"
    model.write_text(json.dumps(reader_model(lines, locations), indent=2) + "\n", encoding="utf-8")
    args = ["node", "scripts/render.mjs", str(model), "--source", str(source)]
    subprocess.run([*args, "--check"], cwd=ROOT, check=True)
    reports = output / "report"
    subprocess.run([*args, "--out", str(reports)], cwd=ROOT, check=True)
    evidence = (reports / "evidence.md").read_text(encoding="utf-8")
    assert "PDF page 1, left column" in evidence and "PDF page 1, right column" in evidence
    assert "Page 2 is image-only" in (reports / "report.md").read_text(encoding="utf-8")
    assert IMAGE_TEXT not in evidence
    print("PDF column order, line regions, partial coverage, and Reader evidence verified.")


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("output", nargs="?", type=Path)
    args = parser.parse_args()
    if args.output:
        output = args.output.resolve()
        output.mkdir()
        verify(output)
    else:
        with TemporaryDirectory() as folder:
            verify(Path(folder))
