"""Recover adjacent date columns when Indra groups them with percentages."""

import re
from xml.etree import ElementTree as ET

# Only parse the escaped, one-row-per-line HTML emitted by Indra.
_TABLE = re.compile(r"^<table>\n(?:<tr>[^\n]*</tr>\n)+</table>$", re.MULTILINE)
_HEADING = re.compile(r"([^%]*%)\s+([^%]+)")
_RATE = re.compile(r"([-+\u2212]?\d+(?:[.,]\d+)?\s*%)(?:\s+(.+))?")
_DATE = re.compile(r"\b(?:\d{1,2}[./-]\d{1,2}[./-]\d{2,4}|\d{4}[./-]\d{1,2}[./-]\d{1,2})\b")


def _columns(table: ET.Element) -> list[list[tuple[ET.Element, int]]]:
    """Index each anchor by logical column, including spans over adjacent prices."""
    columns: list[list[tuple[ET.Element, int]]] = []
    occupied: dict[int, int] = {}
    for r, row in enumerate(table):
        column = 0
        for i, cell in enumerate(row):
            spans = (cell.get("colspan", "1"), cell.get("rowspan", "1"))
            if (
                cell.tag != ("td" if r else "th")
                or len(cell)
                or cell.attrib.keys() - {"colspan", "rowspan"}
                or not all(re.fullmatch("[1-9][0-9]{0,3}", v) for v in spans)
            ):
                return []
            width, height = map(int, spans)
            while occupied.get(column, 0) > r:
                column += 1
            if (column + width + 1) * len(table) > 4096 or r + height > len(table):
                return []
            for col in range(column, column + width):
                if occupied.get(col, 0) > r:
                    return []
                occupied[col] = r + height
                if not r:
                    columns.append([])
                if col >= len(columns):
                    return []
                columns[col].append((row, i))
            column += width
        if any(occupied[c] <= r for c in range(len(columns))):
            return []
    return columns


def _repair(match: re.Match[str]) -> str:
    original = match[0]
    if "%" not in original:
        return original
    try:
        table = ET.fromstring(original)
    except ET.ParseError:
        return original
    columns = _columns(table)
    if len(columns) < 2:
        return original
    for anchors in columns:
        header, index = anchors[0]
        label = header[index]
        title = _HEADING.fullmatch(label.text or "")
        if not title or label.attrib:
            continue
        # A '%' heading alone is ambiguous. Require repeated rates with dates.
        pairs = [(title[1], title[2])]
        for row, i in anchors[1:]:
            cell = row[i]
            text = "" if cell.get("colspan") else (cell.text or "")
            rate = _RATE.fullmatch(text)
            left, right = (rate[1], rate[2] or "") if rate else ("", text)
            if right and ("%" in right or not _DATE.search(right)):
                break
            pairs.append((left, right))
        if len(pairs) != len(anchors) or sum(bool(a and b) for a, b in pairs[1:]) < 2:
            continue
        for (row, i), (left, right) in zip(anchors, pairs, strict=True):
            cell = row[i]
            if span := cell.get("colspan"):
                cell.set("colspan", str(int(span) + 1))
                continue
            cell.text = left
            note = ET.Element(cell.tag, cell.attrib)
            note.text = right
            row.insert(i + 1, note)
        return ET.tostring(table, encoding="unicode", short_empty_elements=False)
    return original


def separate_rate_columns(markdown: str) -> str:
    return _TABLE.sub(_repair, markdown)
