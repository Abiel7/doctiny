"""Prepare the paper and type for the scanner rig from the project's sample PDF."""

from pathlib import Path

import pypdfium2 as pdfium
from fontTools.ttLib import TTFont
from reportlab.lib import colors
from reportlab.pdfgen.canvas import Canvas

ROOT = Path(__file__).resolve().parents[2]
WORK = ROOT / ".cache-art"


def first_page(path: Path, name: str) -> None:
    with pdfium.PdfDocument(path) as doc:
        page = doc[0]
        bitmap = page.render(scale=2.5)
        bitmap.to_pil().save(WORK / name)
        bitmap.close()
        page.close()


def make_paper() -> None:
    first_page(ROOT / "web/public/samples/alpine-lakes.pdf", "source.png")
    c = Canvas(str(WORK / "output.pdf"), pagesize=(612, 792), invariant=True)
    ink = colors.HexColor("#15191f")
    orange = colors.HexColor("#eb3b13")
    blue = colors.HexColor("#0f4387")
    c.setFillColor(ink)
    c.setFont("Courier-Bold", 32)
    c.drawString(42, 731, "# Alpine Lake Survey")
    c.setFont("Courier-Bold", 22)
    c.drawString(42, 679, "Summer field observations from the")
    c.drawString(42, 648, "Canadian Rockies")
    c.setFillColor(blue)
    c.setFont("Courier-Bold", 22)
    c.drawString(42, 592, "![Figure 1](images/page-1-figure-1.png)")
    c.setFillColor(orange)
    c.setFont("Courier-Bold", 25)
    c.drawString(42, 530, "## Survey overview")
    c.setFont("Courier", 19)
    c.setFillColor(ink)
    for i, line in enumerate(
        [
            "At first light, the surface of Moraine Lake",
            "was almost perfectly still. By noon, a pale",
            "band of glacial sediment had spread from",
            "the inlet toward the center of the lake.",
            "We returned to three stations to record",
            "how water clarity varied with depth.",
        ]
    ):
        c.drawString(42, 481 - 27 * i, line)
    c.setFont("Courier-Bold", 25)
    c.setFillColor(orange)
    c.drawString(42, 268, "## Field measurements")
    c.setFont("Courier", 19)
    c.setFillColor(ink)
    for i, line in enumerate(
        [
            "| Station       | Depth | Temp | Clarity |",
            "| ------------- | ----- | ---- | ------- |",
            "| North shore   | 3.2   | 9.4  | 2.8     |",
            "| Central basin | 14.6  | 6.1  | 5.3     |",
            "| Glacial inlet | 5.8   | 4.7  | 1.2     |",
        ]
    ):
        c.drawString(42, 218 - 32 * i, line)
    c.showPage()
    c.save()
    first_page(WORK / "output.pdf", "receipt.png")


def fonts() -> None:
    from fontTools.varLib.instancer import instantiateVariableFont

    source = (
        ROOT
        / "node_modules/@fontsource-variable/red-hat-display/files/red-hat-display-latin-wght-normal.woff2"
    )
    font = TTFont(source)
    font.flavor = None
    instantiateVariableFont(font, {"wght": 850}, inplace=True)
    font.save(WORK / "logo.ttf")


if __name__ == "__main__":
    WORK.mkdir(exist_ok=True)
    make_paper()
    fonts()
