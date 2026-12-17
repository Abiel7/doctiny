"""Page coordinates are normalized to the displayed crop, including page rotation."""

import math

from pypdfium2 import raw


def bounded(box):
    if not all(math.isfinite(x) for x in box):
        raise ValueError("Invalid coordinate")
    return [round(max(0.0, min(1.0, float(x))), 7) for x in box]


def union(boxes):
    x, y, r, b = zip(*boxes)
    return [min(x), min(y), max(r), max(b)]


def area(box):
    return max(0.0, box[2] - box[0]) * max(0.0, box[3] - box[1])


def iou(a, b):
    common = area([max(a[0], b[0]), max(a[1], b[1]), min(a[2], b[2]), min(a[3], b[3])])
    return common / max(area(a) + area(b) - common, 1e-12)


class Canvas:
    def __init__(self, pg):
        self.pg = pg
        self.width, self.height = pg.get_size()
        if not 0 < self.width <= 100000 or not 0 < self.height <= 100000:
            raise ValueError("Invalid page dimensions")
        self.bbox = list(pg.get_bbox())
        self.rotation = pg.get_rotation()

    def xy(self, x, y):
        a, b, c, d = self.bbox
        u = (x - a) / (c - a)
        v = (d - y) / (d - b)
        return {0: (u, v), 90: (1 - v, u), 180: (1 - u, 1 - v), 270: (v, 1 - u)}[self.rotation]

    def box(self, rect):
        a, b = self.xy(rect[0], rect[1])
        c, d = self.xy(rect[2], rect[3])
        return bounded([min(a, c), min(b, d), max(a, c), max(b, d)])

    def info(self):
        return {
            "width_pt": self.width,
            "height_pt": self.height,
            "crop_pt": self.bbox,
            "rotation": self.rotation,
        }


def unturn(box, angle, w, h):
    # Reverse Indra's counter-clockwise quarter-turn, back to visible page coordinates.
    def point(x, y):
        return {
            0: (x / w, y / h),
            90: (1 - y / w, x / h),
            180: (1 - x / w, 1 - y / h),
            270: (y / w, 1 - x / h),
        }[angle]

    a, b = point(*box[:2])
    c, d = point(*box[2:])
    return bounded([min(a, c), min(b, d), max(a, c), max(b, d)])


def visible(layer, index):
    obj = raw.FPDFText_GetTextObject(layer, index)
    if not obj:
        return True
    mode = raw.FPDFTextObj_GetTextRenderMode(obj)
    return mode not in (3, 7)
