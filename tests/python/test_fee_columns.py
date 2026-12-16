"""Regression for a detector line spanning two columns on an image-only page."""

import json
from pathlib import Path
from xml.etree import ElementTree

import pypdfium2 as pdfium

from doctiny import DocTiny

PACKET = Path(__file__).resolve().parents[2] / "web/public/samples/oslo-baerum.pdf"


def test_rates_and_dates_survive_native_pdf_and_real_scan(tmp_path: Path) -> None:
    path = tmp_path / "scan.pdf"
    with pdfium.PdfDocument(PACKET) as packet, pdfium.PdfDocument.new() as scan:
        scan.import_pages(packet, [3, 5])
        assert scan[1].get_textpage().count_chars() == 0
        scan.save(path)
    document = DocTiny(threads=2).read(path)
    digital, scanned = document.pages
    assert digital.source == "text"
    assert digital.markdown and digital.markdown.count("%</td><td>Fra ") == 8
    assert "<td>-67%</td><td>Fra 01.01.2026</td>" in digital.markdown
    assert "<td>0%</td><td>Fra 01.01.2025</td>" in digital.markdown
    assert scanned.source == "ocr"
    markdown = scanned.markdown
    assert markdown and json.loads(document.render("json"))["pages"][1]["markdown"] == markdown
    table = ElementTree.fromstring(
        markdown[markdown.index("<table>") : markdown.index("</table>") + 8]
    )
    rows = [[cell.text or "" for cell in row] for row in table]
    assert rows[0][-2:] == ["Endring i %", "Merknad"]
    assert rows[1][-2:] == ["", "Fra 01.01.2026"]
    values = [row for row in rows if row[-1] == "Fra 01.01.2026"]
    assert len(values) == 16
    assert all(len(row) == 7 for row in values)
    assert [row[-2] for row in values[2:]] == [
        "2,60%",
        "2,60%",
        "2,60%",
        "7,34%",
        "0,00%",
        "0,00%",
        "0,00%",
        "2,60%",
        "2,60%",
        "2,60%",
        "9,95%",
        "2,60%",
        "2,60%",
        "2,60%",
    ]
    assert values[5][-5:] == ["28,21", "30,28", "2,07", "7,34%", "Fra 01.01.2026"]
    assert table[3][0].get("colspan") == "7"


def test_preserve_other_cells_and_escaped_text() -> None:
    from doctiny.tables import separate_rate_columns

    table = """<table>
<tr><th>Item</th><th>Rate % Effective</th><th>Total</th></tr>
<tr><td>A &amp; B</td><td>-0.25% From 2028-05-01</td><td>8</td></tr>
<tr><td>&lt;note&gt;</td><td>+12,5 % 4/9/27</td><td>9</td></tr>
<tr><td>C</td><td>2%</td><td>10</td></tr>
<tr><td>D</td><td></td><td>11</td></tr>
</table>"""
    result = separate_rate_columns(table)
    assert "<td>A &amp; B</td><td>-0.25%</td><td>From 2028-05-01</td><td>8</td>" in result
    assert "<td>&lt;note&gt;</td><td>+12,5 %</td><td>4/9/27</td><td>9</td>" in result
    assert "<td>C</td><td>2%</td><td></td><td>10</td>" in result
    assert "<td>D</td><td></td><td></td><td>11</td>" in result
    assert separate_rate_columns(result) == result
    for original in (
        table.replace("Effective", ""),
        table.replace("From 2028-05-01", "off retail"),
        table.replace(">2%<", ">ambiguous<"),
        table.replace("<td>D", '<td rowspan="2">D'),
    ):
        assert separate_rate_columns(original) == original


def test_spanning_price_header_before_merged_column() -> None:
    from doctiny.tables import separate_rate_columns

    table = """<table>
<tr><th colspan="2">Prices</th><th>Change % Effective</th></tr>
<tr><td>100</td><td>101</td><td>1% as of 1/2/27</td></tr>
<tr><td>100</td><td>102</td><td>2% as of 1/2/28</td></tr>
</table>"""
    repaired = separate_rate_columns(table)
    assert '<th colspan="2">Prices</th><th>Change %</th><th>Effective</th>' in repaired
    assert "<td>1%</td><td>as of 1/2/27</td>" in repaired
