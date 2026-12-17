"""CPU page evidence. Keep original text and offsets separate from proposed identifiers."""

from __future__ import annotations

import hashlib
import math
import re
import time
from collections import defaultdict

from pypdfium2 import raw

from .geometry import Canvas, area, union, visible
from .util import EXTRACTOR, Problem, digest

# Deliberately conservative. Unknown conventions can still be supplied verbatim by the reviewer.
TAG_CORE = r"(?:[0-9]{1,5}[-_])?[A-Z]{1,8}(?:[-_]?\d{2,8}|[-_]\d)(?:[.-][A-Z0-9]{1,9}){0,3}[A-Z]{0,3}"
TAG = re.compile(r"(?<![\w./-])(?:[A-Z]{1,7} \d{2,7}\.\d{1,4}|" + TAG_CORE + r")(?![\w/-]|\.\w)")
FRAGMENT = re.compile(r"[A-Za-z0-9]+(?:[-_.][A-Za-z0-9]+)*-?")
MAX_CHARS = 220000
MAX_HITS = 25000
MAX_PIXELS = 11_000_000


def exact_hits(text, known):
    found = {(m.start(), m.end()) for m in TAG.finditer(text)}
    # Index first character for literal register matching. Never interpret tags as expressions.
    groups = defaultdict(list)
    for s in known:
        if s:
            groups[s[0]].append(s)
    if groups:
        # Group by length for identifiers with common prefixes, bounding work on large registers.
        sizes = {c: sorted({len(t) for t in lst}) for c, lst in groups.items()}
        lookup = set(known)
        for i, ch in enumerate(text):
            if ch not in groups or i and (text[i - 1].isalnum() or text[i - 1] in "_-"):
                continue
            for n in sizes[ch]:
                if i + n > len(text):
                    break
                if i + n < len(text) and (text[i + n].isalnum() or text[i + n] in "_-"):
                    continue
                if text[i : i + n] in lookup:
                    found.add((i, i + n))
    if len(found) > MAX_HITS:
        raise Problem("Too many tag candidates on one sheet")
    return sorted(found)


def raw_text(layer):
    n = layer.count_chars()
    if n > MAX_CHARS:
        raise Problem("Sheet exceeds the character limit")
    # PDFium indexes characters, not UTF-16 code units. Preserve this correspondence for every box.
    return "".join(
        chr(c) if 0 < c <= 0x10FFFF and not 0xD800 <= c <= 0xDFFF else "\ufffd"
        for c in (raw.FPDFText_GetUnicode(layer, j) for j in range(n))
    )


class Native:
    def __init__(self, canvas, layer):
        self.canvas = canvas
        self.layer = layer
        self.text = raw_text(layer)
        self.glyph = {}
        self.locations = []
        self.issues = set()
        self.angle = {}
        self.visible = {}
        self.covered = set()

    def box(self, start, stop):
        for i in range(start, stop):
            if i not in self.glyph:
                self.glyph[i] = self.layer.get_charbox(i)
        return union([self.glyph[i] for i in range(start, stop) if not self.text[i].isspace()])

    def orientation(self, i):
        if i not in self.angle:
            self.angle[i] = round(-math.degrees(raw.FPDFText_GetCharAngle(self.layer, i))) % 360
        return self.angle[i]

    def add(self, parts, route):
        token = "".join(self.text[a:b] for a, b in parts)
        rect = union([self.box(a, b) for a, b in parts])
        box = self.canvas.box(rect)
        flags = []
        if route == "geometry":
            flags.append("reconstructed")
        if not area(box) or box[2] - box[0] > 0.75 or box[3] - box[1] > 0.75:
            flags.append("check_bounds")
        if not all(
            visible(self.layer, i) for a, b in parts for i in range(a, b) if not self.text[i].isspace()
        ):
            flags.append("hidden_text")
            self.issues.add("hidden_text")
        self.locations.append(
            {
                "tag": token,
                "route": route,
                "box": box,
                "flags": flags,
                "chunks": [
                    {"start": a, "stop": b, "box": self.canvas.box(self.box(a, b))} for a, b in parts
                ],
                "direction": self.orientation(parts[0][0]),
            }
        )

    def reunite(self, known):
        # Form local text runs along each baseline. This can recover vertically printed labels
        # whose characters are separated by another object in PDF reading order.
        lanes = defaultdict(list)
        for part in FRAGMENT.finditer(self.text):
            a, b = part.span()
            if b - a > 40:
                continue
            angle = self.orientation(a)
            if angle not in (0, 90, 180, 270):
                continue
            l, bot, r, top = self.box(a, b)
            if angle == 0:
                left, right, base, h = l, r, bot, top - bot
            if angle == 90:
                left, right, base, h = bot, top, -r, r - l
            if angle == 180:
                left, right, base, h = -r, -l, -top, top - bot
            if angle == 270:
                left, right, base, h = -top, -bot, l, r - l
            if h < 1:
                continue
            lanes[angle].append((left, right, base, h, a, b))
        for lane in lanes.values():
            lane.sort()
            for j, (left, right, base, h, a, b) in enumerate(lane):
                for k in range(j + 1, min(j + 48, len(lane))):
                    x1, _x2, base2, h2, c, d = lane[k]
                    if x1 - right > h * 0.46:
                        break
                    if (
                        x1 - right < -h * 0.10
                        or abs(base2 - base) > h * 0.22
                        or not 0.62 * h <= h2 <= 1.50 * h
                    ):
                        continue
                    if c == b or d == a:
                        continue
                    if c > b and self.text[b:c].isspace() and "\n" not in self.text[b:c]:
                        continue
                    joined = self.text[a:b] + self.text[c:d]
                    if not (joined in known or TAG.fullmatch(joined)):
                        continue
                    if (a, b) in self.covered and (c, d) in self.covered:
                        continue
                    self.add([(a, b), (c, d)], "geometry")
                    break

    def collect(self, known):
        for a, b in exact_hits(self.text, known):
            self.covered.add((a, b))
            self.add([(a, b)], "text")
        self.reunite(known)
        if len(self.locations) > MAX_HITS:
            raise Problem("Too many tag candidates on one sheet")


def ocr_occurrences(data, known):
    for i, line in enumerate(data["lines"]):
        text = line["text"]
        words = line["words"]
        spans = []
        cursor = 0
        for word in words:
            loc = text.find(word["text"], cursor)
            if loc < 0:
                continue
            cursor = loc + len(word["text"])
            spans.append((loc, cursor, word["box"]))
        for a, b in exact_hits(text, known):
            matched = [box for x, y, box in spans if x < b and y > a]
            flags = ["ocr_candidate"]
            if not matched:
                flags.append("line_bounds")
            if line["confidence"] < 0.88:
                flags.append("low_confidence")
            yield {
                "tag": text[a:b],
                "route": "ocr",
                "line": i,
                "start": a,
                "stop": b,
                "box": union(matched) if matched else line["box"],
                "confidence": line["confidence"],
                "flags": flags,
            }


def extract(pg, registered=(), *, cache_get=None, cache_put=None):
    start = time.perf_counter()
    canvas = Canvas(pg)
    layer = pg.get_textpage()
    try:
        native = Native(canvas, layer)
        known = set(registered)
        native.collect(known)
    finally:
        layer.close()
    images = []
    for image in pg.get_objects(filter=[raw.FPDF_PAGEOBJ_IMAGE]):
        if len(images) >= 5000:
            raise Problem("Too many images on one sheet")
        images.append(canvas.box(image.get_bounds()))
    flags = native.issues
    if not any(c.isalnum() for c in native.text):
        flags.add("no_text")
    if "\ufffd" in native.text:
        flags.add("invalid_characters")
    if sum(area(box) for box in images) >= 0.08:
        flags.add("substantial_raster")
    if images and "substantial_raster" not in flags and any(area(b) > 0.02 for b in images):
        flags.add("embedded_image")
    need = bool(
        flags.intersection(
            {"invalid_characters", "hidden_text", "no_text", "substantial_raster", "embedded_image"}
        )
    )
    scan = None
    ran = 0
    scanned_ms = 0
    if need:
        t0 = time.perf_counter()
        zoom = min(
            200 / 72,
            4100 / max(canvas.width, canvas.height),
            math.sqrt(MAX_PIXELS / (canvas.width * canvas.height)),
        )
        bm = pg.render(scale=zoom, grayscale=True)
        try:
            arr = bm.to_numpy()
            key = digest([EXTRACTOR, arr.shape, hashlib.sha256(arr.tobytes()).hexdigest()])
            scan = cache_get(key) if cache_get else None
            if scan is None:
                from .ocr import recognize

                scan = recognize(arr)
                ran = 1
                if cache_put:
                    cache_put(key, scan)
            scanned_ms = round(1000 * (time.perf_counter() - t0), 4)
        finally:
            bm.close()
        native.locations.extend(ocr_occurrences(scan, known))
        if not scan["lines"]:
            flags.add("no_recognized_text")
        if zoom < 1.5:
            flags.add("reduced_resolution")
    return dict(
        engine=EXTRACTOR,
        **canvas.info(),
        native_text=native.text,
        images=images,
        occurrences=native.locations,
        ocr=scan,
        flags=sorted(flags),
    ), {
        "inference_calls": ran,
        "ocr_cache_hits": int(need and not ran),
        "scan_ms": scanned_ms,
        "processing_ms": round((time.perf_counter() - start) * 1000, 4),
    }
