"""An illustrated processor for the "How it works" panel, built with Blender."""

import random

import bpy
from scanner import box, cylinder, ink, lamp, macro, material, mesh, path, scene, steel, text

# Keep the studio from the scanner rig.
for obj in list(scene.objects):
    if obj.type not in {"CAMERA", "LIGHT"}:
        bpy.data.objects.remove(obj, do_unlink=True)

rng = random.Random(71)
resist = material("Signal solder mask", "d93600", 0.39, grain=0.22)
copper = material("Traces", "ff7018", 0.36, metal=0.42)
shadow = material("Trace edge", "b92a01", 0.4)
epoxy = material("Package", "222222", 0.48, grain=0.43)
ceramic = material("Insulators", "a78467", 0.38, metal=0.18, grain=0.1)
case = material("Aluminium", "bebfc1", 0.27, metal=0.88, grain=0.1)
gold = material("Contacts", "d0a060", 0.3, metal=0.76)
white = material("Ink", "fcf9eb", 0.49)
print_ink = material("Laser engraving", "e9e9e7", 0.47, metal=0.22)
black = material("Concave dimples", "11120f", 0.42)
box("Printed board", (0, 0, -0.22), (15, 15, 0.44), 0.1, resist, 0.012)
box("Package base", (0, 0, 0.2), (3.72, 3.72, 0.23), 0.10, ink, 0.041)
box("Package", (0, 0, 0.33), (3.64, 3.64, 0.29), 0.097, epoxy, 0.061)
cylinder("Index mark", (-1.47, 1.46, 0.476), 0.103, 0.004, black, vertices=44)
cylinder("Index core", (-1.46, 1.46, 0.478), 0.084, 0.002, ink, vertices=44)


def flip(x, y, side):
    return [(x, y), (-x, -y), (y, -x), (-y, x)][side]


def wire(name, side, pts, r, m):
    return path(name, [(*flip(x, y, side), z) for x, y, z in pts], r, m)


def part(side, x, y, z, w, d, h, r, m):
    return box(
        "Component",
        (*flip(x, y, side), z),
        ((w if side < 2 else d), (d if side < 2 else w), h),
        r,
        m,
        0.011,
        4,
    )


def via(x, y):
    cylinder("Via", (x, y, 0.007), 0.055, 0.011, gold, 0.003, 20)
    cylinder("Via hole", (x, y, 0.016), 0.033, 0.009, ink, 0, 20)


def trace(pts, side):
    wire("Isolation", side, [(x, y, 0.004) for x, y in pts], 0.022, shadow)
    wire("Copper trace", side, [(x, y, 0.016) for x, y in pts], 0.013, copper)


for side in range(4):
    for i in range(24):
        x = (i - 11.5) * 0.141
        part(side, x, 2.196, 0.026, 0.089, 0.425, 0.035, 0.025, gold)
        part(side, x, 2.206, 0.048, 0.091, 0.247, 0.07, 0.021, case)
        # Bent gull-wing leads with a flat foot on the circuit board.
        section = [
            (1.80, 0.195),
            (1.981, 0.195),
            (2.021, 0.178),
            (2.094, 0.075),
            (2.14, 0.05),
            (2.284, 0.05),
            (2.30, 0.078),
            (2.14, 0.09),
            (2.124, 0.108),
            (2.064, 0.21),
            (2.01, 0.243),
            (1.80, 0.243),
        ]
        verts = [(*flip(x + dx, y, side), z) for dx in (-0.032, 0.032) for y, z in section]
        n = len(section)
        faces = [(j, (j + 1) % n, (j + 1) % n + n, j + n) for j in range(n)] + [
            tuple(reversed(range(n))),
            tuple(range(n, n * 2)),
        ]
        obj = mesh("Lead", verts, faces, steel)
        bevel = obj.modifiers.new("Bend", "BEVEL")
        bevel.width = 0.01
        bevel.segments = 3
        branch = 1 if i >= 12 else -1
        edge = 11.5 - abs(i - 11.5)
        y = 2.47 + (edge % 6) * 0.131
        length = 0.22 * branch if (edge > 5) else 0.64 * branch
        terminal = y + abs(length)
        x2 = x + length
        pts = [(x, 2.38), (x, y), (x2, terminal)]
        if rng.random() < 0.38:
            pts.append((x2, terminal + 0.16))
            via(*flip(*pts[-1], side))
        else:
            pts.extend(
                [
                    (x2, terminal + 0.82),
                    (x2 + branch * 0.33, terminal + 1.15),
                    (x2 + branch * 0.33, 6.1),
                ]
            )
        trace(pts, side)
    for x in (-2.48, 2.48):
        for j in range(3):
            y = -1.59 + j * 0.49
            part(side, x, y, 0.028, 0.19, 0.39, 0.048, 0.035, steel)
            part(side, x, y, 0.114, 0.151, 0.334, 0.146, 0.035, case)
            part(side, x, y, 0.133, 0.157, 0.191, 0.15, 0.021, ink if j == 2 else ceramic)
    for j in range(10):
        x = -2.109 - 0.112 * j
        y = -2.62
        trace([(x, y), (x, -3.3), (x - 0.7, -4), (x - 0.7, -6.1)], side)
    wire(
        "Print", side, [(1.96, 2.39, 0.013), (1.96, 1.96, 0.013), (2.39, 1.96, 0.013)], 0.017, white
    )
    for j in range(5):
        x = (j - 2) * 0.391
        part(side, x, 3.91, 0.041, 0.294, 0.59, 0.081, 0.025, case)
        part(side, x, 3.91, 0.126, 0.275, 0.41, 0.184, 0.025, ceramic if j % 2 == 0 else black)
    for j in range(6):
        via(*flip(2.65, 0.06 + j * 0.202, side))
    for j in range(7):
        y = -1.44 + j * 0.49
        part(side, 3.48, y, 0.05, 0.71, 0.31, 0.094, 0.024, gold)
        part(side, 3.48, y, 0.152, 0.624, 0.259, 0.215, 0.024, case)
        part(side, 3.48, y, 0.18, 0.388, 0.27, 0.205, 0.02, black)

text("Maker", (-1.445, 0.97, 0.478), "DATALAB", 0.191, print_ink, 1.34)
text("Model", (-1.47, 0.265, 0.479), "Indra Tiny", 0.587, white, 0.953)
text("Serie", (-1.441, -0.39, 0.478), "OCR    /    V1", 0.215, print_ink, 1.1)
for i in range(22):
    x = -1.414 + i * 0.069
    w = rng.uniform(0.009, 0.051)
    box("Identifier", (x, -1.225, 0.478), (w, 0.365, 0.003), 0.0001, print_ink)
for x, y in [(1.31, -1.195)]:
    for i in range(3):
        off = i * 0.076
        wire(
            "Etch",
            0,
            [
                (x - 0.16 + off, y - 0.034 - off, 0.483),
                (x - 0.16 + off, y + 0.194 - off, 0.483),
                (x + 0.006 + off, y + 0.194 - off, 0.483),
                (x + 0.072 + off, y + 0.13 - off, 0.483),
                (x + 0.072 + off, y - 0.034 - off, 0.483),
            ],
            0.017,
            print_ink,
        )
text("Mark", (-1.71, 2.85, 0.022), "DT-01", 0.187, white, 1.08)
text("Mark", (1.15, -2.95, 0.022), "U6", 0.203, white, 1.12)
lamp("Silver reflection", (-3, 1, 5), 240, 2.25, target=(0, 0, 0), aspect=0.1)
macro((2.51, -5.4, 9.9), (0, 0, 0.38), 66, 1.55)
bpy.ops.render.render(write_still=True)
