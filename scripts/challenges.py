"""Build the mixed PDF and scan evaluation sets. Run with uv run scripts/challenges.py."""

from __future__ import annotations

import hashlib
import io
import random
import re
from pathlib import Path
from urllib.request import urlopen

import pypdfium2 as pdfium
from reportlab.lib.colors import HexColor
from reportlab.lib.utils import ImageReader
from reportlab.pdfgen.canvas import Canvas

ROOT = Path(__file__).resolve().parents[1]
DEST = ROOT / "web/public/samples"
CACHE = ROOT / ".cache-art/papers"
# Municipal decisions and a proposed fee schedule. See docs/sources.md.
SOURCES = {
    "oslo": (
        "https://www.oslo.kommune.no/get-file/1235033/f0ee8f93044a0bdfa53ff5381dc0fc42eb6dc49e8ecb9fc419a89e6c706199ef/",
        "2024b62992e9c7ca2322a795e2767a14f62add27d8d695c23e51faf719816b68",
    ),
    "baerum": (
        "https://www.baerum.kommune.no/globalassets/styringsdokumenter/bop-2026-2029/vedlegg-priser-og-gebyrsatser-for-kommunale-tjenester-2026.pdf",
        "9740372b758e6568df6ee252dab5953f28fdfbaafea9c46bd92d989913bcfc32",
    ),
    "osloplan": (
        "https://www.oslo.kommune.no/get-file/110900/24b1da42f4364dfc1d9dd0cf74153b594deef0be25a29f85c34fd690b267daaa",
        "bdd4ef8d9f1220b28ef00e8c623eed94141b44e38d2d106fd426098c1465ec2b",
    ),
    "baerumplan": (
        "https://www.baerum.kommune.no/globalassets/om-barum-kommune/organisasjon/styrende-dokumenter/kommuneplan/arealdel/bestemmelser-og-retningslinjer---kommuneplanens-arealdel-2022-42---med-punkter-unntatt-rettsvirkning.pdf",
        "7215afe37b7b821c674cd8a2ada182db5dd203fd03f95cde97588172d84faff6",
    ),
    "2611.38018v1": (
        "https://arxiv.org/pdf/2611.38018v1",
        "3307ea6583ab1f1600e0047a52d2b60b735e6ac1f5f49e714316a10ec3426d9d",
    ),
    "2604.08538v3": (
        "https://arxiv.org/pdf/2604.08538v3",
        "4aea0dedad40b55d3f3a8f347063dd2b82e05843bbf2b2470ad1faf07a224b5f",
    ),
}


def extract(identifier: str, number: int) -> bytes:
    """Page positions are 1-based PDF indices, not the printed page labels."""
    url, digest = SOURCES[identifier]
    path = CACHE / f"{identifier}.pdf"
    if path.exists():
        data = path.read_bytes()
    else:
        with urlopen(url, timeout=90) as response:
            data = response.read()
    if hashlib.sha256(data).hexdigest() != digest:
        raise ValueError(f"Changed source for {identifier}. Check its contents before updating.")
    if not path.exists():
        path.write_bytes(data)
    with pdfium.PdfDocument(data) as doc, pdfium.PdfDocument.new() as extracted:
        extracted.import_pages(doc, [number - 1])
        return save(extracted)


def save(doc: pdfium.PdfDocument) -> bytes:
    buffer = io.BytesIO()
    doc.save(buffer)
    # Keep the field width so offsets in the cross-reference table don't move.
    data = re.sub(
        rb"/CreationDate\(D:\d{14}[+-]\d\d'\d\d'\)",
        b"/CreationDate(D:20261215000000+00'00')",
        buffer.getvalue(),
        count=1,
    )
    # Replace PDFium's random trailer IDs with a digest of the page content.
    token = hashlib.sha256(data.rpartition(b"trailer")[0]).hexdigest()[:32].encode()
    return re.sub(
        rb"/ID\[<[0-9A-F]{32}><[0-9A-F]{32}>\]",
        b"/ID[<" + token + b"><" + token + b">]",
        data,
    )


def rasterize(pdf: bytes, *, dpi: int, quality: int) -> bytes:
    """Print one page to an image-only PDF while preserving physical page size."""
    bitmap = io.BytesIO()
    result = io.BytesIO()
    with pdfium.PdfDocument(pdf) as doc:
        page = doc[0]
        size = page.get_size()
        page.render(scale=dpi / 72).to_pil().save(bitmap, format="JPEG", quality=quality)
    c = Canvas(result, pagesize=size, invariant=True)
    c.drawImage(ImageReader(bitmap), 0, 0, *size)
    c.save()
    return result.getvalue()


def bundle(name: str, filename: str, pages: list[bytes]) -> None:
    with pdfium.PdfDocument.new() as doc:
        for data in pages:
            with pdfium.PdfDocument(data) as source:
                doc.import_pages(source)
        path = DEST / filename
        path.write_bytes(save(doc))
    with pdfium.PdfDocument(path) as doc:
        for i, page in enumerate(doc):
            target = DEST / f"{name}.webp" if not i else DEST / f"{name}-{i + 1}.webp"
            page.render(scale=1.9).to_pil().save(target, quality=88)
            page.close()


def form() -> bytes:
    """Three ruled schedules with row-spanning and column-spanning labels."""
    out = io.BytesIO()
    c = Canvas(out, pagesize=(612, 792), invariant=True)
    c.setTitle("Expense allocation schedules, 2025")
    c.setAuthor("DocTiny examples")
    ink = HexColor("#192949")
    line = HexColor("#47566a")
    c.setFillColor(ink)
    c.setFont("Helvetica-Bold", 9)
    c.drawString(34, 749, "NORTH COAST MUTUAL     /     FINANCIAL REPORTING")
    c.drawRightString(578, 749, "FORM EA-7     •     2025")
    c.setFont("Times-Bold", 23)
    c.drawString(34, 708, "Expense allocation schedules")
    c.setFont("Helvetica", 10)
    c.drawString(
        34,
        688,
        "For the year ended 31 December 2025. Values in whole dollars. Parentheses indicate credits.",
    )
    c.setLineWidth(0.6)
    c.setStrokeColor(line)
    c.line(34, 737, 578, 737)

    def schedule(top: int, label: str, rows: list[tuple[str, ...]]) -> None:
        c.setFillColor(ink)
        c.setFont("Helvetica-Bold", 11)
        c.drawString(34, top + 10, label)
        xs = [34, 160, 228, 296, 364, 432, 500, 578]
        c.setFillColor(HexColor("#e0e7ee"))
        c.rect(34, top - 37, 544, 37, stroke=0, fill=1)
        c.setFillColor(HexColor("#eff2f5"))
        c.rect(34, top - 37 - 19 * len(rows), 544, 19, stroke=0, fill=1)
        c.setFillColor(ink)
        c.line(34, top, 578, top)
        c.line(xs[1], top - 19, xs[5], top - 19)
        for i, x in enumerate(xs):
            c.line(x, top - (19 if i in (2, 4) else 0), x, top - 37 - 19 * len(rows))
        for i in range(len(rows) + 1):
            y = top - 37 - 19 * i
            c.line(34, y, 578, y)
        c.setFont("Helvetica-Bold", 8.8)
        c.drawString(42, top - 22, "Expense category")
        for x, name in [(228, "Direct insurance"), (364, "Reinsurance")]:
            c.drawCentredString(x, top - 12, name)
        for i, name in enumerate(("Property", "Liability", "Assumed", "Ceded")):
            c.drawCentredString((xs[i + 1] + xs[i + 2]) / 2, top - 31, name)
        c.drawCentredString(466, top - 22, "Other")
        c.drawCentredString(539, top - 22, "Net total")
        for i, (name, *values) in enumerate(rows):
            c.setFont("Helvetica-Bold" if i == len(rows) - 1 else "Helvetica", 9)
            y = top - 50 - 19 * i
            c.drawString(42, y, name)
            for j, value in enumerate(values):
                c.drawRightString(xs[j + 2] - 7, y, value)

    schedule(
        642,
        "A. Acquisition costs",
        [
            ("Commissions", "42,680", "31,220", "7,440", "(4,980)", "0", "76,360"),
            ("Field inspections", "8,120", "4,080", "325", "(170)", "45", "12,400"),
            ("Broker service fees", "2,610", "1,440", "680", "(220)", "50", "4,560"),
            ("Policy processing", "3,210", "6,250", "0", "0", "160", "9,620"),
            ("Total acquisition", "56,620", "42,990", "8,445", "(5,370)", "255", "102,940"),
        ],
    )
    schedule(
        465,
        "B. Claims administration",
        [
            ("Independent adjusters", "13,210", "16,905", "890", "(645)", "0", "30,360"),
            ("Legal expenses", "3,400", "21,900", "210", "(20)", "10", "25,500"),
            ("Appraisals", "6,150", "4,075", "150", "(550)", "75", "9,900"),
            ("Recovery services", "410", "230", "0", "(300)", "20", "360"),
            ("Total administration", "23,170", "43,110", "1,250", "(1,515)", "105", "66,120"),
        ],
    )
    schedule(
        288,
        "C. Operating expenses",
        [
            ("Salaries", "21,640", "23,700", "2,610", "(660)", "120", "47,410"),
            ("Office and supplies", "9,840", "5,010", "950", "(210)", "85", "15,675"),
            ("Data processing", "3,275", "3,275", "130", "(70)", "40", "6,650"),
            ("Audit fees", "7,100", "7,100", "0", "0", "0", "14,200"),
            ("Total operating", "41,855", "39,085", "3,690", "(940)", "245", "83,935"),
        ],
    )
    c.setFont("Helvetica-Bold", 10)
    c.drawString(34, 127, "Reconciliation")
    c.drawRightString(578, 127, "Net expenses     $252,995")
    c.setFont("Helvetica", 9)
    c.drawString(
        34,
        108,
        "Combine schedules A, B and C after reinsurance credits. Round each item before calculating the totals.",
    )
    c.line(34, 66, 578, 66)
    c.setFont("Helvetica", 8)
    c.drawString(34, 49, "Fictional data for testing document extraction")
    c.drawRightString(578, 49, "EA-7     /     1 of 1")
    c.save()
    return out.getvalue()


def scan() -> bytes:
    """An original, skewed district report with a fine grid, small type and worn paper."""
    out = io.BytesIO()
    c = Canvas(out, pagesize=(612, 792), invariant=True)
    rng = random.Random(125)
    c.setFillColor(HexColor("#eee9db"))
    c.rect(0, 0, 612, 792, stroke=0, fill=1)
    for _ in range(4900):
        c.setFillColor(HexColor(rng.choice(("#e4e0d5", "#e0d7c6", "#f4f0e4", "#d4ccb8"))))
        c.circle(rng.random() * 612, rng.random() * 792, rng.uniform(0.3, 1.0), stroke=0, fill=1)
    c.translate(306, 396)
    c.rotate(-2.15)
    c.translate(-306, -396)
    ink = HexColor("#37362d")
    c.setFillColor(ink)
    c.setStrokeColor(ink)
    c.setFont("Times-Roman", 10)
    c.drawString(48, 745, "Lower Ridge Water Cooperative")
    c.drawRightString(564, 745, "Laboratory bulletin  /  August 2025")
    c.setLineWidth(0.5)
    c.line(48, 738, 564, 738)
    c.setFont("Times-Bold", 22)
    c.drawString(48, 690, "Reservoir monitoring report")
    c.setFont("Times-Italic", 12)
    c.drawString(48, 667, "Summer survey of intake stations and distribution points")
    c.setFont("Times-Bold", 14)
    c.drawString(48, 627, "1. Field sampling")
    c.setFont("Times-Roman", 11.5)
    for i, text in enumerate(
        [
            "During the quarter, technicians collected 1,386 samples from nine intake stations. Measurements",
            "were repeated at the upper outlet after heavy rainfall on July 17. Table 1 reports corrected results",
            "for the six indicators measured at every site. The reference column gives the previous annual mean.",
        ]
    ):
        c.drawString(48, 603 - 15 * i, text)

    def table(top: int, rows: list[tuple[str, ...]]) -> None:
        c.line(48, top, 564, top)
        c.line(48, top - 20, 564, top - 20)
        c.line(48, top - 18 * len(rows) - 4, 564, top - 18 * len(rows) - 4)
        for i, row in enumerate(rows):
            c.setFont("Times-Roman" if i else "Times-Bold", 10.8)
            for text, x in zip(row, (48, 188, 265, 345, 436, 508), strict=True):
                c.drawString(x, top - i * 18 - 14, text)

    table(
        548,
        [
            ("Indicator", "Unit", "Minimum", "Maximum", "Mean", "Reference"),
            ("Chloride", "mg/L", "2.74", "11.63", "6.82", "6.95"),
            ("Conductivity", "µS/cm", "180", "423", "298", "307"),
            ("Dissolved oxygen", "mg/L", "4.72", "10.21", "8.46", "8.43"),
            ("Temperature", "°C", "11.7", "26.9", "18.8", "18.2"),
            ("Nitrate as N", "mg/L", "ND", "1.92", "0.57", "0.61"),
            ("Turbidity", "NTU", "0.06", "1.37*", "0.22", "0.19"),
        ],
    )
    c.setFont("Times-Italic", 10)
    c.drawString(
        48,
        401,
        "Table 1. Combined intake measurements, June through August. ND means below detection.",
    )
    c.setFont("Times-Bold", 14)
    c.drawString(48, 362, "2. Follow-up observations")
    c.setFont("Times-Roman", 11.5)
    c.drawString(
        48,
        338,
        "Three sites were sampled again within 48 hours. Duplicate readings are shown in Table 2.",
    )
    table(
        312,
        [
            ("Station", "Date", "Time", "Sample ID", "NTU", "Repeat"),
            ("East spillway", "17 Jul", "06:45", "R-0717-A", "1.37", "0.32"),
            ("Pump house", "18 Jul", "10:15", "R-0718-B", "0.46", "0.28"),
            ("Lower gate", "19 Jul", "15:30", "R-0719-C", "0.21", "0.18"),
        ],
    )
    c.setFont("Times-Italic", 10)
    c.drawString(
        48,
        218,
        "Table 2. Repeat turbidity checks by station. Samples were processed on the day of collection.",
    )
    c.setFont("Times-Bold", 14)
    c.drawString(48, 182, "3. Records")
    c.setFont("Times-Roman", 11.5)
    c.drawString(
        48,
        158,
        "Archive reference LR-25-084 covers all laboratory readings, field logs and instrument calibration.",
    )
    c.drawString(
        48, 143, "A separate report lists the ten observations excluded from the quarterly average."
    )
    c.line(48, 94, 210, 94)
    c.setFont("Times-Roman", 9.5)
    c.drawString(
        48,
        78,
        "* The storm sample was measured before filtration. No correction was applied to the duplicate.",
    )
    c.setFont("Times-Italic", 9)
    c.drawString(48, 48, "Fictional field record for testing")
    c.drawRightString(564, 48, "Page 3")
    c.save()
    return out.getvalue()


if __name__ == "__main__":
    DEST.mkdir(parents=True, exist_ok=True)
    CACHE.mkdir(parents=True, exist_ok=True)
    bundle(
        "norway",
        "oslo-baerum.pdf",
        [
            extract("osloplan", 3),
            extract("baerumplan", 16),
            extract("oslo", 19),
            extract("baerum", 8),
            rasterize(extract("oslo", 22), dpi=145, quality=68),
            rasterize(extract("baerum", 52), dpi=168, quality=73),
        ],
    )
    bundle(
        "papers",
        "research-papers.pdf",
        [
            extract("2611.38018v1", 5),
            rasterize(extract("2604.08538v3", 6), dpi=165, quality=81),
        ],
    )
    bundle(
        "forms",
        "expense-and-water.pdf",
        [
            form(),
            rasterize(scan(), dpi=128, quality=48),
        ],
    )
