"""Regenerate the three original demonstration documents with uv run scripts/samples.py."""

from __future__ import annotations

import hashlib
import io
from pathlib import Path
from urllib.request import urlopen

import pypdfium2 as pdfium
from reportlab.lib import colors
from reportlab.lib.utils import ImageReader
from reportlab.pdfbase import pdfmetrics
from reportlab.pdfgen.canvas import Canvas

OUTPUT = Path(__file__).resolve().parents[1] / "web" / "public" / "samples"
PHOTO_URL = "https://upload.wikimedia.org/wikipedia/commons/c/c5/Moraine_Lake_17092005.jpg"
PHOTO_SHA = "adb3041e3ac2de4cf3e7c3d186ea2c39a1a811b4a5fff4f888a6711579833d5f"
INK = "#142331"
MUTED = "#425365"
BLUE = "#17587b"
RULE = "#a8b4be"


def text(
    c: Canvas,
    x: float,
    y: float,
    message: str,
    size: float = 13,
    font: str = "Helvetica",
    color: str = INK,
    *,
    right: bool = False,
) -> None:
    c.setFillColor(colors.HexColor(color))
    c.setFont(font, size)
    if right:
        c.drawRightString(x, y, message)
    else:
        c.drawString(x, y, message)


def paragraph(
    c: Canvas,
    y: float,
    message: str,
    *,
    font: str = "Times-Roman",
    size: int = 15,
    left: int = 54,
    span: int = 504,
    leading: int = 20,
) -> float:
    line = ""
    for word in message.split():
        trial = f"{line} {word}".strip()
        if pdfmetrics.stringWidth(trial, font, size) > span:
            text(c, left, y, line, size, font)
            y -= leading
            line = word
        else:
            line = trial
    text(c, left, y, line, size, font)
    return y


def rule(c: Canvas, y: float) -> None:
    c.setLineWidth(0.7)
    c.setStrokeColor(colors.HexColor(RULE))
    c.line(54, y, 558, y)


def table(c: Canvas, y: float, rows: list[list[str]], widths: list[int], step: int = 27) -> None:
    c.setLineWidth(0.65)
    c.setStrokeColor(colors.HexColor(RULE))
    c.setFillColor(colors.HexColor("#e9eff2"))
    c.rect(54, y - step, sum(widths), step, fill=1, stroke=0)
    x = 54
    for width in [*widths, 0]:
        c.line(x, y, x, y - step * len(rows))
        x += width
    for i, row in enumerate(rows):
        rule(c, y - i * step)
        x = 54
        for j, col in enumerate(row):
            right = bool(j)
            text(
                c,
                x + widths[j] - 10 if right else x + 10,
                y - step * (i + 0.5) - 4.2,
                col,
                12.5,
                "Helvetica-Bold" if i == 0 else "Helvetica",
                right=right,
            )
            x += widths[j]
    rule(c, y - len(rows) * step)


def masthead(c: Canvas, page: int) -> None:
    c.setStrokeColor(colors.HexColor(BLUE))
    c.setLineWidth(2.2)
    c.setLineJoin(1)
    c.lines(
        [
            (54, 752, 63, 765),
            (63, 765, 72, 752),
            (67, 759, 72, 766),
            (72, 766, 82, 752),
            (54, 752, 82, 752),
        ]
    )
    text(c, 92, 754, "ALPINE RESEARCH SERIES", 10.5, "Helvetica-Bold", BLUE)
    text(c, 558, 754, "FIELD NOTES   /   08", 10.5, "Helvetica-Bold", BLUE, right=True)
    rule(c, 740)
    rule(c, 52)
    text(c, 54, 32, "Rocky Mountains    /    August 2025", 10.2, "Helvetica", MUTED)
    text(c, 558, 32, f"{page}   /   3", 10.2, "Helvetica", MUTED, right=True)


def report(photo: bytes) -> None:
    c = Canvas(str(OUTPUT / "alpine-lakes.pdf"), pagesize=(612, 792), invariant=True)
    c.setAuthor("DocTiny samples")
    c.setTitle("Alpine Lake Survey")
    masthead(c, 1)
    text(c, 52, 684, "Alpine Lake Survey", 44, "Times-Bold")
    text(
        c, 54, 654, "Summer field observations from the Canadian Rockies", 16, "Times-Italic", MUTED
    )
    c.saveState()
    clip = c.beginPath()
    clip.rect(54, 396, 504, 232)
    c.clipPath(clip, stroke=0)
    c.drawImage(ImageReader(io.BytesIO(photo)), 54, 293, 504, 378)
    c.restoreState()
    text(
        c,
        54,
        378,
        "Figure 1. Moraine Lake in the Valley of the Ten Peaks, Alberta.",
        11.8,
        "Times-Italic",
        MUTED,
    )
    text(c, 54, 334, "Survey overview", 21, "Times-Bold")
    paragraph(
        c,
        307,
        "At first light, the surface of Moraine Lake was almost perfectly still. "
        "By noon, a pale band of glacial sediment had spread from the inlet toward the center of "
        "the lake. We returned to three stations to record how water clarity varied with depth.",
    )
    text(c, 54, 208, "Field measurements", 21, "Times-Bold")
    table(
        c,
        190,
        [
            ["Station", "Depth (m)", "Temp. (C)", "Clarity (m)"],
            ["North shore", "3.2", "9.4", "2.8"],
            ["Central basin", "14.6", "6.1", "5.3"],
            ["Glacial inlet", "5.8", "4.7", "1.2"],
        ],
        [171, 111, 111, 111],
        29,
    )
    c.showPage()
    masthead(c, 2)
    text(c, 52, 684, "Reading the water", 40, "Times-Bold")
    paragraph(
        c,
        643,
        "A white disk lowered over the side of a boat disappears at different depths "
        "as the light changes. On this visit, the difference between stations was visible before "
        "we even unpacked the measuring line.",
    )
    text(c, 54, 544, "Observation protocol", 21, "Times-Bold")
    for i, note in enumerate(
        [
            "Anchor at the marked station and wait for the surface to settle.",
            "Lower the disk on the shaded side of the boat.",
            "Mark the depth at which the disk disappears from view.",
            "Repeat the reading twice and record the average.",
        ]
    ):
        text(c, 54, 510 - i * 27, f"{i + 1}.   {note}", 15, "Times-Roman")
    text(c, 54, 383, "Notes from the shore", 21, "Times-Bold")
    paragraph(
        c,
        352,
        "The northern shore was quiet until a light breeze moved across the valley. "
        "Small ripples broke the reflection of the peaks into thin blue lines. The wind made the "
        "disk harder to see, so we paused until it dropped.",
    )
    paragraph(
        c,
        262,
        "In the central basin, the disk remained visible for another two and a half "
        "meters. The last reading, taken near the glacial inlet, was the shallowest of the day.",
    )
    text(c, 54, 156, "Next visit", 21, "Times-Bold")
    paragraph(
        c,
        128,
        "Return in early September to compare the late summer readings with the first "
        "observations after the spring thaw.",
        size=14,
    )
    c.showPage()
    masthead(c, 3)
    text(c, 52, 684, "Station log", 40, "Times-Bold")
    paragraph(
        c,
        640,
        "We used three readings to check each station. The table lists the depth, "
        "in meters, at which the disk disappeared on each pass.",
    )
    table(
        c,
        559,
        [
            ["Station", "Pass 1", "Pass 2", "Pass 3", "Mean"],
            ["North shore", "2.7", "2.8", "2.9", "2.8"],
            ["Central basin", "5.3", "5.1", "5.5", "5.3"],
            ["Glacial inlet", "1.3", "1.1", "1.2", "1.2"],
        ],
        [160, 86, 86, 86, 86],
        34,
    )
    text(c, 54, 367, "Conditions", 21, "Times-Bold")
    paragraph(
        c,
        338,
        "The lake was calm at sunrise. Thin clouds covered the western ridge during "
        "the first two readings. We completed the last pass just before the afternoon wind arrived.",
    )
    text(c, 54, 232, "About this document", 21, "Times-Bold")
    paragraph(
        c,
        201,
        "This fictional field report was created for DocTiny. The measurements are sample "
        "values for testing document extraction. The photograph of Moraine Lake on page one was "
        "taken by Gorgo and released into the public domain.",
    )
    c.showPage()
    c.save()


def thumbnail(document: bytes, id_: str) -> None:
    with pdfium.PdfDocument(document) as doc:
        page = doc[0]
        bitmap = page.render(scale=1.5)
        bitmap.to_pil().save(OUTPUT / (id_ + ".webp"), quality=90, method=6)
        bitmap.close()
        page.close()


def rasterize(pdf: io.BytesIO, name: str, rotation: int = 0) -> None:
    with pdfium.PdfDocument(pdf.getvalue()) as doc:
        page = doc[0]
        bitmap = page.render(scale=2.5, rotation=rotation)
        bitmap.to_pil().save(OUTPUT / name, quality=93)
        bitmap.close()
        page.close()


def invoice() -> None:
    file = io.BytesIO()
    c = Canvas(file, pagesize=(612, 720), invariant=True)
    text(c, 54, 644, "Birch Studio", 28, "Helvetica-Bold", BLUE)
    text(c, 558, 644, "INVOICE", 28, "Helvetica-Bold", right=True)
    rule(c, 622)
    text(c, 54, 581, "Bill to", 14, "Helvetica-Bold")
    text(c, 54, 555, "Ridgeline Books", 16)
    text(c, 54, 532, "Portland, Oregon", 14)
    text(c, 558, 581, "Invoice 1047", 16, "Helvetica-Bold", right=True)
    text(c, 558, 555, "June 12, 2025", 14, right=True)
    text(c, 558, 532, "Due July 12, 2025", 14, right=True)
    table(
        c,
        477,
        [
            ["Description", "Quantity", "Unit price", "Amount"],
            ["Cover design", "2", "$480.00", "$960.00"],
            ["Map illustration", "3", "$150.00", "$450.00"],
            ["Print proofs", "5", "$20.00", "$100.00"],
        ],
        [212, 85, 102, 105],
        43,
    )
    text(c, 54, 251, "Total due", 20, "Helvetica-Bold")
    text(c, 558, 251, "$1,510.00", 20, "Helvetica-Bold", right=True)
    rule(c, 228)
    text(c, 54, 170, "Payment terms", 16, "Helvetica-Bold")
    text(c, 54, 143, "Please include the invoice number with your payment.", 14)
    text(c, 54, 82, "Thank you for your business.", 14, "Helvetica-Oblique", MUTED)
    c.showPage()
    c.save()
    thumbnail(file.getvalue(), "invoice")
    rasterize(file, "studio-invoice.png")


def letter() -> None:
    file = io.BytesIO()
    c = Canvas(file, pagesize=(612, 672), invariant=True)
    text(c, 54, 605, "Summit Press", 28, "Helvetica-Bold")
    rule(c, 580)
    text(c, 54, 535, "September 14, 2025", 16)
    text(c, 54, 480, "Dear Morgan,", 16)
    paragraph(
        c,
        432,
        "The first set of maps arrived at the studio yesterday. The new paper holds "
        "the blue ink beautifully, even along the smallest rivers.",
        font="Helvetica",
        size=16,
        leading=24,
    )
    paragraph(
        c,
        317,
        "Please send two proofs to the field office before Friday. We can start "
        "binding the books as soon as the team approves the final colors.",
        font="Helvetica",
        size=16,
        leading=24,
    )
    text(c, 54, 183, "Best wishes,", 16)
    text(c, 54, 140, "Robin Hayes", 16, "Helvetica-Bold")
    text(c, 54, 114, "Production editor", 14)
    c.showPage()
    c.save()
    thumbnail(file.getvalue(), "letter")
    rasterize(file, "rotated-letter.jpg", 90)


if __name__ == "__main__":
    OUTPUT.mkdir(parents=True, exist_ok=True)
    with urlopen(PHOTO_URL, timeout=45) as response:
        photo = response.read()
    if hashlib.sha256(photo).hexdigest() != PHOTO_SHA:
        raise ValueError("Photo digest changed. Verify the source and license before updating.")
    report(photo)
    thumbnail((OUTPUT / "alpine-lakes.pdf").read_bytes(), "report")
    invoice()
    letter()
