"""Render the exported GLB (not the undelivered authoring scene) for art review."""
import bpy
import pathlib
import os
from mathutils import Vector
ROOT=pathlib.Path(__file__).resolve().parents[2]
bpy.ops.object.select_all(action="SELECT");bpy.ops.object.delete(use_global=False)
bpy.ops.import_scene.gltf(filepath=str(ROOT/"public/models/obsidian-courtyard.glb"))
scene=bpy.context.scene

def mat(name,color,rough=.8):
    m=bpy.data.materials.new(name);m.use_nodes=True
    p=m.node_tree.nodes.get("Principled BSDF")
    p.inputs["Base Color"].default_value=(*color,1);p.inputs["Roughness"].default_value=rough
    return m

groundmat=mat("Review ground",(.12,.09,.085),.92)
bpy.ops.mesh.primitive_plane_add(size=80,location=(0,0,-.13));bpy.context.object.data.materials.append(groundmat)
floor=mat("Actual courtyard floor",(.28,.26,.24),1)
p=floor.node_tree.nodes.get("Principled BSDF")
nodes=floor.node_tree.nodes;links=floor.node_tree.links
for name,slot,space in [("floor-diff.jpg","Base Color","sRGB"),("floor-rough.jpg","Roughness","Non-Color"),("floor-normal.jpg","Normal","Non-Color")]:
    img=bpy.data.images.load(str(ROOT/"public/models/obsidian"/name));img.colorspace_settings.name=space
    tex=nodes.new("ShaderNodeTexImage");tex.image=img
    if slot=="Normal":
        nm=nodes.new("ShaderNodeNormalMap");nm.inputs["Strength"].default_value=.72;links.new(tex.outputs["Color"],nm.inputs["Color"]);links.new(nm.outputs["Normal"],p.inputs["Normal"])
    elif slot=="Base Color":
        tint=nodes.new("ShaderNodeMixRGB");tint.blend_type="MULTIPLY";tint.inputs[0].default_value=1
        tint.inputs[2].default_value=(.434,.392,.381,1)
        links.new(tex.outputs["Color"],tint.inputs[1]);links.new(tint.outputs["Color"],p.inputs[slot])
    else:links.new(tex.outputs["Color"],p.inputs[slot])
bpy.ops.mesh.primitive_cylinder_add(vertices=8,radius=5.2,depth=.22,location=(0,0,-.11));ring=bpy.context.object;ring.data.materials.append(floor)
for poly in ring.data.polygons:
    for li in poly.loop_indices:
        x,y,z=ring.data.vertices[ring.data.loops[li].vertex_index].co
        ring.data.uv_layers.active.data[li].uv=(x/2.08,y/2.08)
# Review-only scale silhouettes, not exported nor used in the game.
def scale_figure(x,y,color):
    m=mat("Review fighter marker",color,.65)
    for z,r,depth in [(0.42,.18,.62),(1.04,.23,.66)]:
        bpy.ops.mesh.primitive_cylinder_add(vertices=12,radius=r,depth=depth,location=(x,y,z));bpy.context.object.data.materials.append(m)
    bpy.ops.mesh.primitive_uv_sphere_add(radius=.15,segments=16,ring_count=8,location=(x,y,1.55));bpy.context.object.data.materials.append(m)
scale_figure(-1.15,0,(.45,.12,.17));scale_figure(1.15,0,(.12,.27,.36))
def aim(obj,target):obj.rotation_euler=(Vector(target)-obj.location).to_track_quat("-Z","Y").to_euler()
def lamp(loc,target,energy,color,size):
    bpy.ops.object.light_add(type="AREA",location=loc);l=bpy.context.object;l.data.energy=energy;l.data.color=color;l.data.shape="DISK";l.data.size=size;aim(l,target)
lamp((3,-10,10),(0,10,2),3600,(1,.55,.27),10)
lamp((-12,7,14),(0,0,1),3100,(.48,.57,1),13)
lamp((8,16,8),(0,0,2),2200,(1,.26,.08),7)
scene.world.use_nodes=True
bg=scene.world.node_tree.nodes.get("Background")
env=scene.world.node_tree.nodes.new("ShaderNodeTexEnvironment")
env.image=bpy.data.images.load(str(ROOT/"public/models/obsidian/wasteland-sky.hdr"))
scene.world.node_tree.links.new(env.outputs["Color"],bg.inputs["Color"])
bg.inputs["Strength"].default_value=.055
scene.render.engine="CYCLES";scene.cycles.device="CPU";scene.cycles.samples=20
scene.cycles.use_denoising=False
scene.render.resolution_x=900;scene.render.resolution_y=560;scene.render.resolution_percentage=100
scene.view_settings.view_transform="AgX";scene.view_settings.exposure=.45
scene.render.image_settings.file_format="PNG"
bpy.ops.object.camera_add(location=(7.7,-10.5,3.5));cam=bpy.context.object;cam.data.lens=29;aim(cam,(0,5,2));scene.camera=cam
scene.render.filepath=os.environ.get("PALMSTRIKE_ART_PREVIEW","/tmp/obsidian-courtyard-review.png")
bpy.ops.render.render(write_still=True)
