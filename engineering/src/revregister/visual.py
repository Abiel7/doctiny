"""Conservative displayed-page comparison. This is a review aid, never an engineering clearance."""

import ctypes
import re

import numpy as np
from pypdfium2 import raw

from .files import PDF_LOCK
from .geometry import Canvas, area, visible
from .util import digest

LONG_EDGE = 1280
CELL = 24


def issue_object(pg, region, label, page):
    """Locate one standalone native text object. No rectangular area is ever erased."""
    if not region or page["flags"] or page["images"]:
        return None
    x, y, r, d = region

    def intersects(b):
        return b[0] < r and b[2] > x and b[1] < d and b[3] > y

    if any(intersects(o["box"]) for o in page["occurrences"]):
        return None
    layer = pg.get_textpage()
    try:
        canvas = Canvas(pg)
        text = page["native_text"]
        candidates = []
        for m in re.finditer(r"(?<![\w.-])" + re.escape(label) + r"(?![\w.-])", text):
            start, stop = m.span()
            obj = raw.FPDFText_GetTextObject(layer, start)
            if not obj or not visible(layer, start):
                continue
            n = raw.FPDFTextObj_GetText(obj, layer, None, 0)
            if n != len(label.encode("utf-16le")) + 2:
                continue
            buf = (ctypes.c_ushort * (n // 2))()
            raw.FPDFTextObj_GetText(obj, layer, buf, n)
            if bytes(buf)[:-2] != label.encode("utf-16le"):
                continue
            if raw.FPDFTextObj_GetTextRenderMode(obj) not in (0, 1, 2):
                continue
            chars = [
                canvas.box(layer.get_charbox(i)) for i in range(start, stop) if not text[i].isspace()
            ]
            if not chars:
                continue
            from .geometry import union

            b = union(chars)
            if x <= b[0] and y <= b[1] and r >= b[2] and d >= b[3] and area(b) > 0:
                candidates.append((obj, {"label": label, "start": start, "stop": stop, "box": b}))
        return candidates[0] if len(candidates) == 1 else None
    finally:
        layer.close()


def bitmap(doc, n, cell=None, label=None, evidence=None):
    pg = doc[n - 1]
    try:
        w, h = pg.get_size()
        issue = issue_object(pg, cell, label, evidence) if cell else None
        if issue and not raw.FPDFPageObj_SetIsActive(issue[0], False):
            issue = None
        try:
            bm = pg.render(
                scale=LONG_EDGE / max(w, h), draw_annots=True, force_bitmap_format=raw.FPDFBitmap_BGRA
            )
            try:
                return bm.to_numpy().view(np.uint32)[:, :, 0].copy(), [w, h], issue[1] if issue else None
            finally:
                bm.close()
        finally:
            if issue:
                raw.FPDFPageObj_SetIsActive(issue[0], True)
    finally:
        pg.close()


def regions(mask, count):
    """Merge neighboring occupied cells. Bound each component tightly at render resolution."""
    h, w = mask.shape
    # Sparse tag edits need only a few cell indices. Dense redraws use bounded tile reduction.
    if count <= 20000:
        y, x = np.divmod(np.flatnonzero(mask), w)
        occupied = set(zip((x // CELL * CELL).tolist(), (y // CELL * CELL).tolist()))
    else:
        tiles = np.maximum.reduceat(mask, np.arange(0, w, CELL), axis=1)
        tiles = np.maximum.reduceat(tiles, np.arange(0, h, CELL), axis=0)
        ys, xs = np.nonzero(tiles)
        occupied = set(zip((xs * CELL).tolist(), (ys * CELL).tolist()))
    groups = []
    while occupied:
        seed = min(occupied)
        occupied.remove(seed)
        todo = [seed]
        for x, y in todo:
            for i in [-CELL, 0, CELL]:
                for j in [-CELL, 0, CELL]:
                    cell = x + i, y + j
                    if cell in occupied:
                        todo.append(cell)
                        occupied.remove(cell)
        left = min(x for x, y in todo)
        top = min(y for x, y in todo)
        right = min(w, max(x for x, y in todo) + CELL)
        bottom = min(h, max(y for x, y in todo) + CELL)
        sub = mask[top:bottom, left:right]
        xx = np.flatnonzero(sub.any(axis=0))
        yy = np.flatnonzero(sub.any(axis=1))
        a, b, c, d = int(xx[0]), int(yy[0]), int(xx[-1]) + 1, int(yy[-1]) + 1
        groups.append([(left + a) / w, (top + b) / h, (left + c) / w, (top + d) / h])
    return sorted(groups, key=lambda b: (b[1], b[0]))


def compare_images(a, b):
    mask = np.not_equal(a, b)
    count = int(np.count_nonzero(mask))
    return {"size": list(a.shape[::-1]), "pixels": count, "boxes": regions(mask, count) if count else []}


def compare_pair(store, workspace, docs, pages, manifest):
    if not (pages["before"] and pages["after"]):
        return None, {}
    refs = [(pages[k]["sha256"], pages[k]["page"]) for k in ("before", "after")]
    if refs[0] == refs[1]:
        return {"method": "same_source", "boxes": [], "pixels": 0}, {"visual_identical": 1}
    cell = manifest.get("revision_cell")
    config = [cell, manifest["before_revision"], manifest["after_revision"]] if cell else None
    cache_key = digest(
        [
            "display-v3",
            LONG_EDGE,
            CELL,
            refs,
            config,
            [digest(pages[k]["occurrences"]) for k in ("before", "after")] if cell else None,
        ]
    )
    existing = store.cached(workspace, cache_key)
    if existing is not None:
        return existing, {"visual_cache_hits": 1}
    with PDF_LOCK:
        a, size_a, old = bitmap(
            docs["before"], refs[0][1], cell, manifest["before_revision"], pages["before"]
        )
        b, size_b, new = bitmap(
            docs["after"], refs[1][1], cell, manifest["after_revision"], pages["after"]
        )
        if bool(old) != bool(new):
            if old:
                a, size_a, old = bitmap(docs["before"], refs[0][1])
            if new:
                b, size_b, new = bitmap(docs["after"], refs[1][1])
    if size_a != size_b or a.shape != b.shape:
        data = {"method": "different_page_geometry", "boxes": [[0, 0, 1, 1]], "pixels": None}
    else:
        data = dict(method="display_rgb", **compare_images(a, b))
    if cell:
        data["issue_evidence"] = {"before": old, "after": new} if old and new else None
    store.remember(workspace, cache_key, data)
    return data, {"visual_comparisons": 1}


def outside_changes(data, findings, visual):
    if not visual or not visual["boxes"]:
        return False
    if visual["method"] != "display_rgb":
        return True
    footprints = []
    for f in findings:
        if f["kind"] in ("added", "removed", "renamed", "relocated"):
            for k in ("before", "after"):
                footprints.extend(data[k]["occurrences"][i]["box"] for i in f[k])
    for a, b, c, d in visual["boxes"]:
        if not any(
            l - 0.003 <= a and t - 0.003 <= b and r + 0.003 >= c and bottom + 0.003 >= d
            for l, t, r, bottom in footprints
        ):
            return True
    return False
