import math
import os

import bpy
from mathutils import Vector


ROOT = os.path.abspath(os.path.join(os.path.dirname(__file__), ".."))
BLEND_DIR = os.path.join(ROOT, "assets", "blender")
MODEL_DIR = os.path.join(ROOT, "public", "models")
os.makedirs(BLEND_DIR, exist_ok=True)
os.makedirs(MODEL_DIR, exist_ok=True)

bpy.ops.object.select_all(action="SELECT")
bpy.ops.object.delete(use_global=False)
bpy.context.scene.unit_settings.system = "METRIC"
bpy.context.scene.unit_settings.scale_length = 1.0


def material(name, color, roughness=0.7, metallic=0.0, emission=None, emission_strength=0.0):
    mat = bpy.data.materials.new(name)
    mat.diffuse_color = (*color, 1.0)
    principled = mat.node_tree.nodes.get("Principled BSDF")
    principled.inputs["Base Color"].default_value = (*color, 1.0)
    principled.inputs["Roughness"].default_value = roughness
    principled.inputs["Metallic"].default_value = metallic
    if emission is not None:
        key = "Emission Color" if "Emission Color" in principled.inputs else "Emission"
        principled.inputs[key].default_value = (*emission, 1.0)
        principled.inputs["Emission Strength"].default_value = emission_strength
    return mat


cedar = material("Cedar | oiled timber", (0.19, 0.075, 0.035), 0.62)
cedar_light = material("Cedar | cut edge", (0.34, 0.16, 0.075), 0.58)
plaster = material("Warm lime plaster", (0.69, 0.61, 0.47), 0.91)
tile = material("Charcoal ceramic roof tile", (0.075, 0.105, 0.125), 0.48, 0.12)
tile_edge = material("Roof ridge glaze", (0.16, 0.21, 0.23), 0.36, 0.22)
brass = material("Aged brass", (0.46, 0.29, 0.09), 0.3, 0.78)
paper = material("Warm lantern paper", (0.92, 0.59, 0.24), 0.64, 0.0, (1.0, 0.31, 0.06), 1.8)
glass = material("Smoked window glass", (0.11, 0.21, 0.22), 0.28, 0.2)
stone = material("Dark basalt plinth", (0.12, 0.14, 0.15), 0.82)

root = bpy.data.objects.new("PalmStrike Village Dojo", None)
bpy.context.collection.objects.link(root)


def box(name, loc, dims, mat, bevel=0.035, rot=None):
    bpy.ops.mesh.primitive_cube_add(size=1, location=loc)
    obj = bpy.context.object
    obj.name = name
    obj.dimensions = dims
    bpy.ops.object.transform_apply(location=False, rotation=False, scale=True)
    if rot:
        obj.rotation_euler = rot
    if bevel > 0:
        mod = obj.modifiers.new("Soft cut edges", "BEVEL")
        mod.width = bevel
        mod.segments = 2
        obj.modifiers.new("Corner normals", "WEIGHTED_NORMAL")
    obj.data.materials.append(mat)
    obj.parent = root
    return obj


def cylinder(name, loc, radius, depth, mat, vertices=12, rot=None, bevel=0.015):
    bpy.ops.mesh.primitive_cylinder_add(vertices=vertices, radius=radius, depth=depth, location=loc)
    obj = bpy.context.object
    obj.name = name
    if rot:
        obj.rotation_euler = rot
    if bevel > 0:
        mod = obj.modifiers.new("Soft cut edges", "BEVEL")
        mod.width = bevel
        mod.segments = 2
        obj.modifiers.new("Corner normals", "WEIGHTED_NORMAL")
    obj.data.materials.append(mat)
    obj.parent = root
    return obj


# Existing game characters are about 1.72 m tall. This keeps the dojo within
# the same authored scale as the 4.8 m ring and the old 5.6 m-wide facade.
box("Basalt foundation", (0, 0, 0.13), (6.0, 4.55, 0.26), stone, 0.08)
box("Raised timber sill", (0, 0, 0.32), (5.78, 4.34, 0.16), cedar_light, 0.035)
box("Plaster core", (0, 0.0, 1.77), (5.55, 3.95, 2.78), plaster, 0.04)

# Dark structural frame, exposed on the facade and at both gables.
for x in (-2.62, -1.05, 1.05, 2.62):
    box("Facade post", (x, -2.025, 1.78), (0.18, 0.22, 2.83), cedar, 0.025)
for z in (0.48, 2.88):
    box("Facade cross beam", (0, -2.035, z), (5.62, 0.25, 0.19), cedar, 0.025)
for side in (-1, 1):
    box("Side corner post", (side * 2.78, 0.0, 1.74), (0.18, 4.02, 2.82), cedar, 0.03)
    box("Side base rail", (side * 2.79, 0.0, 0.56), (0.2, 4.08, 0.16), cedar_light, 0.025)

# Sliding entry doors with original inlaid slats and a brass crest.
for side in (-1, 1):
    x = side * 0.51
    box("Sliding cedar door", (x, -2.16, 1.54), (0.98, 0.1, 2.03), cedar_light, 0.025)
    for i in range(5):
        sx = x - 0.37 + i * 0.185
        box("Door inset slat", (sx, -2.22, 1.54), (0.055, 0.025, 1.91), cedar, 0.008)
    for z in (0.65, 2.43):
        box("Door brace", (x, -2.23, z), (0.9, 0.035, 0.075), brass, 0.012)
box("Door header plaque", (0, -2.21, 2.66), (1.48, 0.16, 0.34), cedar, 0.025)
box("Plaque inset", (0, -2.305, 2.66), (1.26, 0.035, 0.19), brass, 0.018)
box("Dojo name strip", (0, -2.33, 2.66), (1.16, 0.018, 0.12), cedar, 0.008)

# Side windows, lattice, and paper screens.
for side in (-1, 1):
    x = side * 2.795
    box("Window shadow reveal", (x, -0.1, 1.97), (0.06, 1.2, 1.25), cedar, 0.02)
    box("Window glass", (x + side * 0.04, -0.1, 1.97), (0.035, 0.96, 1.02), glass, 0.006)
    for z in (1.44, 1.97, 2.5):
        box("Window horizontal lattice", (x + side * 0.08, -0.1, z), (0.04, 1.0, 0.055), cedar_light, 0.006)
    for y in (-0.52, -0.1, 0.32):
        box("Window vertical lattice", (x + side * 0.08, y, 1.97), (0.04, 0.055, 1.06), cedar_light, 0.006)

# Gabled roof plates, overlapped ceramic courses, deep eaves, and rounded ridge.
roof_angle = 0.39
for side in (-1, 1):
    box("Gabled roof plane", (side * 1.56, 0, 3.48), (3.55, 4.66, 0.2), tile, 0.055,
        (0, side * roof_angle, 0))
    for row in range(6):
        x = side * (0.38 + row * 0.51)
        z = 4.1 - row * 0.205
        for col in range(9):
            y = -2.05 + col * 0.51 + (row % 2) * 0.035
            box("Overlapped roof tile", (x, y, z), (0.49, 0.53, 0.085), tile_edge if row == 0 else tile,
                0.035, (0, side * roof_angle, 0))
for y in (-2.32, 2.32):
    box("Carved eave beam", (0, y, 2.95), (6.35, 0.18, 0.18), cedar, 0.045)
cylinder("Ceramic ridge cap", (0, 0, 4.2), 0.16, 4.76, tile_edge, vertices=16,
         rot=(math.pi / 2, 0, 0), bevel=0.025)
for side in (-1, 1):
    for y in (-1.96, 1.96):
        cylinder("Ridge end medallion", (side * 0.08, y, 4.2), 0.22, 0.08, brass, vertices=16,
                 rot=(math.pi / 2, 0, 0))
        cylinder("Medallion inset", (side * 0.08, y + (0.05 if y < 0 else -0.05), 4.2), 0.12, 0.025,
                 cedar, vertices=12, rot=(math.pi / 2, 0, 0), bevel=0.004)

# Lanterns and hanging noren create warm practical light around the entry.
for side in (-1, 1):
    x = side * 2.26
    box("Lantern top cap", (x, -2.27, 2.56), (0.42, 0.3, 0.08), cedar, 0.025)
    box("Lantern paper body", (x, -2.27, 2.31), (0.33, 0.25, 0.4), paper, 0.025)
    for dx in (-0.18, 0.18):
        box("Lantern frame", (x + dx, -2.27, 2.31), (0.035, 0.28, 0.44), cedar, 0.012)
    box("Lantern lower cap", (x, -2.27, 2.06), (0.42, 0.3, 0.08), cedar, 0.025)
    cylinder("Lantern hanger", (x, -2.27, 2.78), 0.025, 0.35, brass, vertices=10)
    cylinder("Lantern tassel", (x, -2.27, 1.99), 0.025, 0.18, brass, vertices=10)
for i in range(4):
    x = -0.57 + i * 0.38
    box("Noren panel", (x, -2.07, 2.37), (0.36, 0.07, 0.82), cedar_light, 0.015)
    box("Noren lower seam", (x, -2.115, 1.99), (0.28, 0.025, 0.045), brass, 0.01)

# Place a simple original wooden training dummy at the right end of the step.
cylinder("Training dummy trunk", (3.8, -0.45, 1.2), 0.15, 1.75, cedar, vertices=16)
for z, length in ((1.62, 0.75), (1.35, 0.56)):
    cylinder("Training dummy arm", (3.8, -0.45, z), 0.055, length, cedar_light, vertices=12,
             rot=(0, math.pi / 2, 0))
box("Training dummy base", (3.8, -0.45, 0.4), (0.58, 0.55, 0.14), stone, 0.035)

# Stage preview with a transparent, soft studio background.
scene = bpy.context.scene
scene.render.engine = "CYCLES"
scene.cycles.samples = 24
scene.render.resolution_x = 900
scene.render.resolution_y = 680
scene.render.resolution_percentage = 100
scene.render.image_settings.file_format = "PNG"
scene.render.film_transparent = False
scene.world.color = (0.035, 0.045, 0.055)
scene.view_settings.view_transform = "AgX"

def aim(obj, point):
    obj.rotation_euler = (Vector(point) - obj.location).to_track_quat("-Z", "Y").to_euler()

bpy.ops.object.camera_add(location=(8.7, -11.5, 7.2))
camera = bpy.context.object
camera.name = "Dojo three-quarter preview"
aim(camera, (0, 0, 2.0))
camera.data.lens = 52
scene.camera = camera

for name, loc, power, size, color in (
    ("Warm key", (1, -7, 8), 1350, 6.0, (1.0, 0.78, 0.52)),
    ("Cool fill", (-6, -2, 4), 850, 5.0, (0.48, 0.68, 1.0)),
    ("Roof rim", (1, 5, 6), 1700, 4.0, (1.0, 0.47, 0.2)),
):
    bpy.ops.object.light_add(type="AREA", location=loc)
    lamp = bpy.context.object
    lamp.name = name
    lamp.data.energy = power
    lamp.data.shape = "DISK"
    lamp.data.size = size
    lamp.data.color = color
    aim(lamp, (0, 0, 1.8))

preview = os.path.join(os.path.dirname(__file__), "village_dojo_preview.png")
scene.render.filepath = preview

# Export only the authored dojo, never the preview camera or lights.
bpy.context.view_layer.update()
mesh_objects = [obj for obj in root.children_recursive if obj.type == "MESH"]
for obj in mesh_objects:
    obj["evidence_status"] = "estimated"
    obj["evidence_basis"] = "Original game prop authored against the existing 5.6 m arena-house footprint and 1.72 m fighter scale."
corners = [obj.matrix_world @ Vector(corner) for obj in mesh_objects for corner in obj.bound_box]
dimensions = [max(point[axis] for point in corners) - min(point[axis] for point in corners) for axis in range(3)]
evidence_path = os.path.join(BLEND_DIR, "village_dojo_evidence.md")
with open(evidence_path, "w", encoding="utf-8") as evidence_file:
    evidence_file.write(
        "# Village Dojo asset notes\n\n"
        "All geometry and materials in this model were authored for PalmStrike in Blender. "
        "No third-party mesh or texture is included.\n\n"
        "The scale is estimated from the existing game world: its procedural dojo facade is 5.6 m wide, "
        "and its player fighter is authored at 1.72 m tall. This is an in-game scale reference, "
        "not a real-world survey measurement. The Blender file records each mesh as estimated.\n\n"
        f"Current mesh bounds (Blender world axes): {dimensions[0]:.2f} × {dimensions[1]:.2f} × {dimensions[2]:.2f} m.\n\n"
        "The preview is a studio render for shape and material review. No phone footage or scan was supplied, "
        "so camera solving and claims about real-place accuracy do not apply to this fictional stage prop.\n"
    )
bpy.ops.object.select_all(action="DESELECT")
for obj in root.children_recursive:
    obj.select_set(True)
bpy.context.view_layer.objects.active = root.children[0]
glb_path = os.path.join(MODEL_DIR, "village-dojo.glb")
bpy.ops.export_scene.gltf(filepath=glb_path, export_format="GLB", use_selection=True,
                          export_apply=True, export_yup=True, export_animations=False)

scene.render.filepath = preview
scene.render.resolution_percentage = 70
bpy.ops.render.render(write_still=True)

scene.camera = None
for obj in list(scene.objects):
    if obj.type in {"CAMERA", "LIGHT"}:
        bpy.data.objects.remove(obj, do_unlink=True)
bpy.ops.object.select_all(action="DESELECT")
root.select_set(True)
bpy.context.view_layer.objects.active = root
bpy.ops.wm.save_as_mainfile(filepath=os.path.join(BLEND_DIR, "village_dojo.blend"))
print("DOJO_EXPORT", glb_path, os.path.getsize(glb_path))
print("DOJO_PREVIEW", preview)
