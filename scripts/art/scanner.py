"""DocTiny's original scanner model. Run with Blender's bpy and scripts/art/prints.py."""

from __future__ import annotations

import math
import os
from pathlib import Path

import bpy
from mathutils import Vector

ROOT = Path(__file__).resolve().parents[2]
WORK = ROOT / ".cache-art"
bpy.ops.wm.read_factory_settings(use_empty=True)
scene = bpy.context.scene


def rgb(code):
    def linear(v):
        x = v / 255
        return x / 12.92 if x <= 0.04045 else ((x + 0.055) / 1.055) ** 2.4

    return [linear(v) for v in bytes.fromhex(code)] + [1]


def material(name, code, rough=0.38, metal=0, grain=0, glow=0):
    m = bpy.data.materials.new(name)
    if m.node_tree is None:
        m.use_nodes = True
    nt = m.node_tree
    shader = nt.nodes.get("Principled BSDF")
    shader.inputs["Base Color"].default_value = rgb(code)
    shader.inputs["Roughness"].default_value = rough
    shader.inputs["Metallic"].default_value = metal
    if glow:
        shader.inputs["Emission Color"].default_value = rgb(code)
        shader.inputs["Emission Strength"].default_value = glow
    if grain:
        coords = nt.nodes.new("ShaderNodeTexCoord")
        noise = nt.nodes.new("ShaderNodeTexNoise")
        noise.inputs["Scale"].default_value = 110
        noise.inputs["Detail"].default_value = 2
        bump = nt.nodes.new("ShaderNodeBump")
        bump.inputs["Strength"].default_value = grain
        bump.inputs["Distance"].default_value = 0.0036
        nt.links.new(coords.outputs["Object"], noise.inputs["Vector"])
        nt.links.new(noise.outputs["Fac"], bump.inputs["Height"])
        nt.links.new(bump.outputs["Normal"], shader.inputs["Normal"])
    return m


def mesh(name, verts, faces, mat):
    data = bpy.data.meshes.new(name)
    data.from_pydata(verts, [], faces)
    data.update()
    obj = bpy.data.objects.new(name, data)
    scene.collection.objects.link(obj)
    if mat:
        obj.data.materials.append(mat)
    return obj


def smooth(obj, amount=0, segments=5):
    if amount:
        modifier = obj.modifiers.new("Chamfer", "BEVEL")
        modifier.width = amount
        modifier.segments = segments
        modifier.limit_method = "ANGLE"
        modifier.harden_normals = True
    for poly in obj.data.polygons:
        poly.use_smooth = True
    modifier = obj.modifiers.new("Weighted finish", "WEIGHTED_NORMAL")
    modifier.keep_sharp = True
    return obj


def box(name, p, s, r, mat, edge=0, segments=12):
    w, d, h = s
    r = min(r, w / 2 - 0.00001, d / 2 - 0.00001)
    pts = []
    for k, (x, y) in enumerate([(1, 1), (-1, 1), (-1, -1), (1, -1)]):
        for i in range(segments + 1):
            a = (k + i / segments) * math.pi / 2
            pts.append(((w / 2 - r) * x + r * math.cos(a), (d / 2 - r) * y + r * math.sin(a)))
    n = len(pts)
    verts = [(x, y, z) for z in (-h / 2, h / 2) for x, y in pts]
    faces = [(i, (i + 1) % n, (i + 1) % n + n, i + n) for i in range(n)]
    faces.extend([tuple(reversed(range(n))), tuple(range(n, 2 * n))])
    obj = mesh(name, verts, faces, mat)
    obj.location = p
    if mat:
        smooth(obj, edge, 6)
    return obj


def cut(obj, tool):
    m = obj.modifiers.new("Recess", "BOOLEAN")
    m.operation = "DIFFERENCE"
    m.object = tool
    m.solver = "EXACT"
    bpy.context.view_layer.objects.active = obj
    if len(obj.modifiers) > 1:
        bpy.ops.object.modifier_move_to_index(modifier=m.name, index=0)
    bpy.ops.object.modifier_apply(modifier=m.name)
    bpy.data.objects.remove(tool, do_unlink=True)


def cylinder(name, p, r, h, mat, edge=0, vertices=96):
    bpy.ops.mesh.primitive_cylinder_add(vertices=vertices, radius=r, depth=h, location=p)
    obj = bpy.context.object
    obj.name = name
    if mat:
        obj.data.materials.append(mat)
        smooth(obj, edge)
    return obj


def path(name, points, width, mat):
    data = bpy.data.curves.new(name, "CURVE")
    data.dimensions = "3D"
    data.resolution_u = 12
    data.bevel_depth = width
    data.bevel_resolution = 4
    data.use_fill_caps = True
    curve = data.splines.new("POLY")
    curve.points.add(len(points) - 1)
    for pt, co in zip(curve.points, points, strict=True):
        pt.co = (*co, 1)
    data.materials.append(mat)
    obj = bpy.data.objects.new(name, data)
    scene.collection.objects.link(obj)
    return obj


def text(name, pos, value, size, mat, spacing=1, font="logo.ttf"):
    data = bpy.data.curves.new(name, "FONT")
    data.body = value
    data.font = bpy.data.fonts.load(str(WORK / font), check_existing=True)
    data.align_x = "LEFT"
    data.align_y = "CENTER"
    data.size = size
    data.extrude = 0.0015
    data.resolution_u = 10
    data.space_character = spacing
    data.materials.append(mat)
    obj = bpy.data.objects.new(name, data)
    scene.collection.objects.link(obj)
    obj.location = pos
    return obj


def lamp(name, p, power, size, target=(0, 0, 1.3), color=(1, 1, 1), aspect=1):
    light = bpy.data.lights.new(name, "AREA")
    light.energy = power
    light.color = color
    light.shape = "RECTANGLE"
    light.size = size
    light.size_y = size * aspect
    obj = bpy.data.objects.new(name, light)
    scene.collection.objects.link(obj)
    obj.location = p
    obj.rotation_euler = (Vector(target) - obj.location).to_track_quat("-Z", "Y").to_euler()
    return obj


ivory = material("Ivory shell", "c9c7c1", 0.38, grain=0.25)
porcelain = material("Ceramic finish", "e0dfd9", 0.32, grain=0.17)
side = material("Cool gray", "b4b3b0", 0.42, grain=0.28)
rubber = material("Rubber feet", "242525", 0.64)
graphite = material("Graphite", "141617", 0.29, metal=0.07, grain=0.15)
vent = material("Vents", "252727", 0.58)
deep = material("Interior", "060707", 0.67)
steel = material("Anodised silver", "a5a9a7", 0.29, metal=0.8)
glass = material("Polished display", "0f1517", 0.14, metal=0.18)
ink = material("Markings", "191a1a", 0.5)
red = material("Signal orange", "ff4c04", 0.26, grain=0.15)
red_edge = material("Deep orange", "e93a05", 0.31)
led = material("LED", "2ae34f", 0.24, glow=2.6)
dots = material("LCD", "e2f7ff", 0.43, glow=1.25)
black = material("Shadow", "101010", 0.7)

# Chassis, gasket and paper exit.
for x in (-2.65, 2.65):
    for y in (-1.02, 1.02):
        cylinder("Foot", (x, y, 0.097), 0.218, 0.194, rubber, 0.03)
box("Base", (0, 0, 0.27), (6.55, 3.12, 0.26), 0.44, graphite, 0.095)
lower = box("Enclosure", (0, 0, 0.62), (6.78, 3.28, 0.68), 0.45, ivory, 0.10)
box("Shell joint", (0, 0, 0.968), (6.723, 3.232, 0.086), 0.44, vent, 0.025)
top = box("Scanner deck", (0, 0, 1.318), (6.8, 3.30, 0.66), 0.45, porcelain, 0.118)
cut(lower, box("Mouth", (0, -1.63, 0.835), (5.65, 0.62, 0.63), 0.12, None))
box("Outlet surround", (0, -1.59, 0.742), (5.58, 0.09, 0.436), 0.027, graphite, 0.022)
box("Shadow inside", (0, -1.642, 0.785), (5.36, 0.03, 0.238), 0.01, deep, 0.01)
for x in (-2.4, -1.6, -0.8, 0, 0.8, 1.6, 2.4):
    roll = cylinder("Drum", (x, -1.654, 0.875), 0.048, 0.65, rubber, 0.009, 32)
    roll.rotation_euler.y = math.pi / 2
box("Steel guide", (0, -1.657, 0.634), (5.29, 0.05, 0.044), 0.014, steel, 0.008)
for x in [-2.94, 2.94]:
    box("Latch", (x, -1.626, 0.726), (0.038, 0.025, 0.135), 0.01, side, 0.005)

# Rear inlet, soft-touch lateral guides, roller and alignment marks.
cut(top, box("Feed", (0, 0.89, 1.66), (5.72, 0.54, 0.32), 0.18, None))
box("Feed well", (0, 0.89, 1.54), (5.67, 0.50, 0.085), 0.17, graphite, 0.022)
box("Feed channel", (0, 0.89, 1.576), (5.45, 0.22, 0.035), 0.085, deep, 0.012)
for x in (-2.645, 2.645):
    box("Paper guide", (x, 0.906, 1.717), (0.31, 0.36, 0.30), 0.095, side, 0.038)
    for i in (-1, 0, 1):
        box(
            "Guide knurl",
            (x + i * 0.066, 0.906, 1.869),
            (0.027, 0.21, 0.015),
            0.012,
            porcelain,
            0.004,
        )
for i in range(-24, 25):
    box(
        "Pitch",
        (i * 0.102, 0.46, 1.649),
        (0.012, 0.115 if i % 4 == 0 else 0.052, 0.003),
        0.005,
        side,
    )

# Knurled orange scan button.
bx, by = 2.47, -0.415
cut(top, cylinder("Button socket", (bx, by, 1.67), 0.553, 0.32, None))
cylinder("Raised rim", (bx, by, 1.575), 0.547, 0.163, side, 0.013)
cylinder("Recess", (bx, by, 1.644), 0.5, 0.05, graphite, 0.014)
cylinder("Outer grip", (bx, by, 1.708), 0.461, 0.163, red_edge, 0.042)
cylinder("Scan", (bx, by, 1.767), 0.46, 0.121, red, 0.04)
for sx in (-1, 1):
    for sy in (-1, 1):
        x, y = bx + 0.177 * sx, by + 0.166 * sy
        path(
            "Focus",
            [
                (x - 0.092 * sx, y, 1.827),
                (x - 0.03 * sx, y, 1.827),
                (x - 0.009 * sx, y - 0.009 * sy, 1.827),
                (x, y - 0.03 * sy, 1.827),
                (x, y - 0.089 * sy, 1.827),
            ],
            0.015,
            porcelain,
        )
path("Read", [(bx - 0.19, by, 1.827), (bx + 0.19, by, 1.827)], 0.016, porcelain)

# The little dot-matrix display.
sx, sy = 0.73, -0.415
cut(top, box("Display inset", (sx, sy, 1.676), (1.757, 0.89, 0.256), 0.215, None))
box("Display rim", (sx, sy, 1.598), (1.747, 0.878, 0.114), 0.21, side, 0.02)
box("Display glass", (sx, sy, 1.633), (1.697, 0.83, 0.069), 0.185, glass, 0.026)
font = {
    "O": ["01110", "10001", "10001", "10001", "10001", "10001", "01110"],
    "C": ["01111", "10000", "10000", "10000", "10000", "10000", "01111"],
    "R": ["11110", "10001", "10001", "11110", "10100", "10010", "10001"],
}
for j, char in enumerate("OCR"):
    for row, line in enumerate(font[char]):
        for col, bit in enumerate(line):
            if bit == "1":
                cylinder(
                    "Pixel",
                    (sx + (col + j * 6 - 8) * 0.057, sy + (3 - row) * 0.057, 1.669),
                    0.021,
                    0.003,
                    dots,
                    vertices=12,
                )
cylinder("Activity bezel", (1.768, by, 1.649), 0.072, 0.01, steel, 0.004)
cylinder("Activity light", (1.768, by, 1.656), 0.046, 0.017, led, 0.007)
for i in range(10):
    y = -0.94 + 0.195 * i
    tool = box("Grip", (3.39, y, 0.63), (0.22, 0.080, 0.341), 0.037, None)
    cut(lower, tool)
    box("Air vent", (3.329, y, 0.63), (0.113, 0.076, 0.339), 0.035, vent, 0.005)
for i in range(14):
    box(
        "Roller pitch",
        (-2.644 + i * 0.087, -1.651, 1.295),
        (0.032, 0.006, 0.12 if i % 4 == 0 else 0.056),
        0.002,
        side,
    )
text("Model", (2.17, -1.653, 1.310), "DT-01", 0.163, vent, 1.06).rotation_euler.x = math.pi / 2
for x in (-3.06, 3.06):
    head = cylinder("Screw", (x, 0.89, 1.65), 0.056, 0.008, steel, 0.003)
    box("Screw head", (x, 0.89, 1.656), (0.081, 0.014, 0.002), 0.006, graphite)

for i in range(6):
    box("Ribs", (-0.61 + 0.068 * i, sy, 1.65), (0.034, 0.56, 0.009), 0.016, side, 0.004)


# A stacked, cut-paper D stamped in the housing.
def mark(cx, cy, size):
    for i in range(3):
        offset = i * 0.11
        pts = [
            (cx + size * (x + offset), cy + size * (y - offset), 1.650)
            for x, y in [(-0.45, -0.27), (-0.45, 0.5), (0.07, 0.50), (0.31, 0.27), (0.31, -0.27)]
        ]
        if i < 2:
            pts = [
                *pts[:3],
                (pts[2][0] + 0.085 * size, pts[2][1] - 0.085 * size, 1.650),
                (pts[1][0] + 0.085 * size, pts[1][1] - 0.085 * size, 1.650),
                (pts[0][0] + 0.085 * size, pts[0][1] - 0.085 * size, 1.650),
            ]
        mesh("Insignia", pts, [tuple(reversed(range(len(pts))))], ink)


mark(-2.68, -0.39, 0.49)
text("Wordmark", (-2.32, -0.39, 1.650), "DocTiny", 0.452, ink, 0.969)

paper_material = material("Paper", "fafaf7", 0.64, grain=0.16)


def paper(name, image, width, extent, point):
    m = paper_material.copy()
    m.name = name
    nt = m.node_tree
    nt.nodes.get("Principled BSDF").inputs["Specular IOR Level"].default_value = 0.12
    tex = nt.nodes.new("ShaderNodeTexImage")
    tex.image = bpy.data.images.load(str(WORK / image), check_existing=True)
    tex.extension = "EXTEND"
    nt.links.new(tex.outputs["Color"], nt.nodes.get("Principled BSDF").inputs["Base Color"])
    nx, ny = 24, 96

    def coordinates(length):
        vertices, uv = [], []
        for j in range(ny + 1):
            distance = length * j / ny
            for i in range(nx + 1):
                u = i / nx
                x = width * (u - 0.5)
                y, z = point(distance, u)
                vertices.append((x, y, z))
                row = length - distance if name == "Original" else distance
                uv.append((u, 1 - row / (width * 792 / 612)))
        return vertices, uv

    vertices, _ = coordinates(extent)
    faces = []
    for y in range(ny):
        for x in range(nx):
            i = y * (nx + 1) + x
            f = (i, i + 1, i + nx + 2, i + nx + 1)
            faces.append(f if name == "Original" else tuple(reversed(f)))
    sheet = mesh(name, vertices, faces, m)
    data = sheet.data
    channel = data.uv_layers.new()

    def feed(length):
        vertices, uv = coordinates(length)
        for vert, pos in zip(data.vertices, vertices, strict=True):
            vert.co = pos
        for loop in data.loops:
            channel.data[loop.index].uv = uv[loop.vertex_index]
        data.update()

    feed(extent)
    for poly in data.polygons:
        poly.use_smooth = True
    solid = sheet.modifiers.new("Thickness", "SOLIDIFY")
    solid.thickness = 0.014
    sheet.data.materials.append(paper_material)
    solid.material_offset = 1
    return feed


def original(t, u):
    return 0.89 + 0.29 * t + 0.065 * t * t + 0.26 * math.sin(t * 1.33) + 0.21 * (
        u - 0.5
    ) * t / 4, 1.55 + 0.886 * t - 0.019 * t * t + 0.04 * math.sin(t * 1.35 + u * 2)


def receipt(t, u):
    # Curl the emerging edge naturally. Once vertical, it rolls back onto itself.
    r = 0.68
    arc = max(0, t - 2.58) / r
    dy = r * math.sin(arc + 0.706) - r * math.sin(0.706)
    dz = r * math.cos(0.706) - r * math.cos(arc + 0.706)
    t = min(2.58, t)
    return -1.61 - t - dy, dz + 0.768 - 0.705 * (
        1 - math.cos(min(math.pi, t * 1.52))
    ) / 2 + 0.82 * max(0, t - 2.06) ** 2 + 0.048 * math.sin(u * 6) * min(t * 0.35, 1)


input_tray = paper("Original", "source.png", 4.96, 3.81, original)
output_tray = paper("Markdown", "receipt.png", 4.91, 2.58, receipt)

floor = box("Studio floor", (0, 0, -0.05), (200, 200, 0.1), 1, porcelain, 0.004)
floor.is_shadow_catcher = True
world = bpy.data.worlds.new("Studio")
scene.world = world
if world.node_tree is None:
    world.use_nodes = True
world.node_tree.nodes["Background"].inputs["Color"].default_value = rgb("ecf2ff")
world.node_tree.nodes["Background"].inputs["Strength"].default_value = 0.33
lamp("Key", (-4.8, -3.6, 9.1), 910, 4.3, color=(1, 0.967, 0.93))
lamp("Strip", (3.2, 3.7, 7.3), 365, 4.3, color=(0.92, 0.965, 1), aspect=0.5)
lamp("Fill", (1, -6, 4.4), 130, 6.5, color=(1, 1, 1))
camera = bpy.data.cameras.new("Studio")
view = bpy.data.objects.new("Camera", camera)
scene.collection.objects.link(view)
view.location = (8.8, -15.9, 12.9)
target = Vector((0, -0.16, 1.43))
view.rotation_euler = (target - view.location).to_track_quat("-Z", "Y").to_euler()
scene.camera = view
camera.type = "PERSP"
camera.lens = 73
camera.ortho_scale = 10.25
scene.render.engine = "CYCLES"
scene.render.film_transparent = True
scene.cycles.samples = int(os.getenv("SAMPLES", "8"))
scene.cycles.use_denoising = True
scene.cycles.max_bounces = 4
scene.cycles.diffuse_bounces = 2
scene.cycles.glossy_bounces = 2
scene.cycles.transparent_max_bounces = 4
scene.render.resolution_x = int(os.getenv("SIZE", "800"))
scene.render.resolution_y = scene.render.resolution_x
scene.render.resolution_percentage = 100
scene.render.threads_mode = "FIXED"
scene.render.threads = 10
scene.render.image_settings.file_format = "PNG"
scene.render.image_settings.color_mode = "RGBA"
scene.render.filepath = str(WORK / (os.getenv("RENDER", "first") + ".png"))
scene.view_settings.view_transform = "Khronos PBR Neutral"
scene.view_settings.look = "None"


def animate():
    # The same camera, shading and lens as the hero poster. The display is a
    # physical matrix of emissive pixels inset into the top of the shell.
    output = WORK / "frames"
    output.mkdir(exist_ok=True)
    scene.render.use_persistent_data = True
    button = [
        (obj, obj.location.z)
        for obj in scene.objects
        if obj.name.startswith(("Scan.", "Focus", "Outer grip", "Read")) or obj.name == "Scan"
    ]
    letters = [obj for obj in scene.objects if obj.name.startswith("Pixel")]
    glow = material("Ready", "8cffa4", 0.26, glow=1.2)
    activity = material("Active", "ff6912", 0.27, glow=2)
    led_mesh = scene.objects["Activity light"].data
    check = [(i, abs(i + 2) - 3) for i in range(-5, 5)]
    tick = [
        cylinder("Check", (sx + x * 0.065, sy + y * 0.06, 1.669), 0.032, 0.003, glow, vertices=16)
        for x, y in check
    ]
    bar = [
        cylinder("Progress", (sx + i * 0.17, sy, 1.669), 0.05, 0.003, dots, vertices=20)
        for i in range(-3, 4)
    ]

    def ease(start, stop, t):
        q = min(1, max(0, (t - start) / (stop - start)))
        return q * q * (3 - 2 * q)

    for frame in range(int(os.getenv("START", "0")), int(os.getenv("END", "66"))):
        t = frame / 30
        press = ease(0, 0.066, t) - ease(0.086, 0.235, t)
        for obj, initial in button:
            obj.location.z = initial - 0.133 * press
        feed = 0.34 * ease(0.09, 0.51, t) + 0.66 * ease(0.52, 1.15, t) - ease(1.31, 2.115, t)
        issue = 0.38 * ease(0.17, 0.56, t) + 0.62 * ease(0.59, 1.225, t) - ease(1.385, 2.09, t)
        input_tray(3.81 - 3.76 * feed)
        output_tray(2.58 + 0.61 * issue)
        reading = 0.083 <= t < 1.16
        ready = 1.16 <= t < 1.96
        led_mesh.materials[0] = activity if reading else led
        for obj in letters:
            obj.hide_render = reading or ready
        for i, obj in enumerate(bar):
            obj.hide_render = not reading or i > int(6.2 * feed)
        for i, obj in enumerate(tick):
            obj.hide_render = not ready or i > int((t - 1.16) * 65)
        scene.render.filepath = str(output / f"{frame:03}.png")
        bpy.ops.render.render(write_still=True)


def macro(p, target, lens, aperture=2):
    focus = Vector(target)
    view.location = p
    view.rotation_euler = (focus - view.location).to_track_quat("-Z", "Y").to_euler()
    # Scene units are roughly 35 mm. Scale the aperture to match.
    camera.dof.use_dof = True
    camera.dof.focus_distance = (focus - view.location).length
    camera.dof.aperture_fstop = aperture / 6
    camera.lens = lens
    scene.render.film_transparent = False
    scene.render.image_settings.color_mode = "RGB"
    if scene.objects.get("Studio floor"):
        floor.is_shadow_catcher = False


if __name__ == "__main__":
    if os.getenv("ANIMATE"):
        animate()
    else:
        if os.getenv("RENDER") == "input":
            macro((4.67, -5.12, 6.6), (0.99, 0.79, 2.03), 78, 2.9)
        if os.getenv("RENDER") == "output":
            macro((2.03, -6.14, 5.81), (-0.69, -1.88, 0.75), 63, 2.2)
        bpy.ops.render.render(write_still=True)
