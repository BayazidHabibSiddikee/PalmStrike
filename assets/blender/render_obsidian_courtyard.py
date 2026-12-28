"""Render the exported GLB (not the undelivered authoring scene) for art review."""
import bpy
import pathlib
import os
import json
from mathutils import Vector, Matrix
ROOT=pathlib.Path(__file__).resolve().parents[2]
bpy.ops.object.select_all(action="SELECT");bpy.ops.object.delete(use_global=False)
bpy.ops.import_scene.gltf(filepath=str(ROOT/"public/models/obsidian-courtyard.glb"))
scene=bpy.context.scene

# Optional exact Three.js instance data, exported by export_courtyard_detail.ts.
# Renderer lighting is a Blender review approximation, not a gameplay frame.
detail_file=os.environ.get("PALMSTRIKE_DETAIL_JSON")
if detail_file:
    data=json.loads(pathlib.Path(detail_file).read_text())
    rock=next(m for m in bpy.data.materials if "Poly Haven Dark Rock" in m.name)
    convert=Matrix(((1,0,0,0),(0,0,-1,0),(0,1,0,0),(0,0,0,1)))
    geometries=[]
    for i,g in enumerate(data["geometries"]):
        coords=g["position"];uv=g["uv"]
        verts=[(coords[k],-coords[k+2],coords[k+1]) for k in range(0,len(coords),3)]
        indices=g["index"] or list(range(len(verts)))
        faces=[tuple(indices[k:k+3]) for k in range(0,len(indices),3)]
        mesh=bpy.data.meshes.new("Runtime scree form "+str(i))
        mesh.from_pydata(verts,[],faces);mesh.update()
        layer=mesh.uv_layers.new(name="UVMap")
        for poly in mesh.polygons:
            for li in poly.loop_indices:
                vi=mesh.loops[li].vertex_index
                layer.data[li].uv=(uv[vi*2],1-uv[vi*2+1])
        mesh.materials.append(rock);geometries.append(mesh)
    for i,instance in enumerate(data["instances"]):
        obj=bpy.data.objects.new("Runtime scree "+str(i),geometries[instance["geometry"]])
        scene.collection.objects.link(obj)
        mat=instance["matrix"]
        m=Matrix(tuple(tuple(mat[col*4+row] for col in range(4)) for row in range(4)))
        obj.matrix_world=convert @ m @ convert.inverted()
        obj.color=(*instance["color"],1)
    print("Imported exact runtime rubble:",len(data["instances"]),"instances;",len(geometries),"forms",flush=True)

def mat(name,color,rough=.8):
    m=bpy.data.materials.new(name);m.use_nodes=True
    p=m.node_tree.nodes.get("Principled BSDF")
    p.inputs["Base Color"].default_value=(*color,1);p.inputs["Roughness"].default_value=rough
    return m

groundmat=mat("Review ground",(.12,.09,.085),.92)
bpy.ops.mesh.primitive_plane_add(size=80,location=(0,0,-.08));ground=bpy.context.object
ground.data.materials.append(groundmat)
if detail_file:
    ground.data.materials[0]=rock
    for poly in ground.data.polygons:
        for li in poly.loop_indices:
            x,y,z=ground.data.vertices[ground.data.loops[li].vertex_index].co
            ground.data.uv_layers.active.data[li].uv=(x/2.833,y/2.833)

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
# Optional live runtime geometry/texture/instance fixture for all 14 lamps.
# Cycles approximates WebGL transparency and light energy for review only.
fire_file=os.environ.get("PALMSTRIKE_FIRELIGHT_JSON")
if fire_file:
    fire=json.loads(pathlib.Path(fire_file).read_text())
    fire_convert=Matrix(((1,0,0,0),(0,0,-1,0),(0,1,0,0),(0,0,0,1)))
    def fire_matrix(values):
        m=Matrix(tuple(tuple(values[col*4+row] for col in range(4)) for row in range(4)))
        return fire_convert @ m @ fire_convert.inverted()
    for batch in fire["batches"]:
        coords=batch["positions"]
        verts=[(coords[k],-coords[k+2],coords[k+1]) for k in range(0,len(coords),3)]
        indices=batch["indices"] or list(range(len(verts)))
        faces=[tuple(indices[k:k+3]) for k in range(0,len(indices),3)]
        mesh=bpy.data.meshes.new(batch["name"]);mesh.from_pydata(verts,[],faces);mesh.update()
        if batch["uv"]:
            uv=mesh.uv_layers.new()
            for poly in mesh.polygons:
                for li in poly.loop_indices:
                    vi=mesh.loops[li].vertex_index
                    uv.data[li].uv=(batch["uv"][vi*2],batch["uv"][vi*2+1])
        spec=batch["material"]
        material=mat(batch["name"],spec["color"],spec["roughness"])
        nodes=material.node_tree.nodes;links=material.node_tree.links
        principled=nodes.get("Principled BSDF")
        principled.inputs["Metallic"].default_value=spec["metalness"]
        principled.inputs["Emission Color"].default_value=(*spec["emissive"],1)
        principled.inputs["Emission Strength"].default_value=spec["emissiveIntensity"]
        if spec["basic"]:
            nodes.clear()
            emission=nodes.new("ShaderNodeEmission");output=nodes.new("ShaderNodeOutputMaterial")
            emission.inputs["Color"].default_value=(*spec["color"],1)
            emission.inputs["Strength"].default_value=2.0 if batch["name"] in ("Flame tongues","Rising sparks") else .75
            if spec["texture"]:
                data=spec["texture"];image=bpy.data.images.new(batch["name"]+" texture",width=data["width"],height=data["height"],alpha=True)
                image.colorspace_settings.name="sRGB"
                image.pixels.foreach_set([v/255 for v in data["rgba"]])
                tex=nodes.new("ShaderNodeTexImage");tex.image=image
                links.new(tex.outputs["Color"],emission.inputs["Color"])
                mul=nodes.new("ShaderNodeMath");mul.operation="MULTIPLY";mul.inputs[1].default_value=spec["opacity"]
                trans=nodes.new("ShaderNodeBsdfTransparent");mix=nodes.new("ShaderNodeMixShader")
                links.new(tex.outputs["Alpha"],mul.inputs[0]);links.new(mul.outputs[0],mix.inputs[0])
                links.new(trans.outputs[0],mix.inputs[1]);links.new(emission.outputs[0],mix.inputs[2]);links.new(mix.outputs[0],output.inputs[0])
            else:links.new(emission.outputs[0],output.inputs[0])
        mesh.materials.append(material)
        for i,matrix in enumerate(batch["instances"]):
            obj=bpy.data.objects.new(batch["name"]+" "+str(i),mesh);scene.collection.objects.link(obj)
            obj.matrix_world=fire_matrix(matrix)
            if spec["basic"]:
                obj.visible_shadow=False
                obj.visible_diffuse=False # approximate the runtime's unlit VFX
        print("Firelight batch",batch["name"],len(batch["instances"]),flush=True)
    for spec in fire["lights"]:
        x,y,z=spec["position"];bpy.ops.object.light_add(type="POINT",location=(x,-z,y))
        light=bpy.context.object;light.data.color=spec["color"];light.data.energy=spec["intensity"]*17;light.data.shadow_soft_size=.45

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
# Optional runtime effect fixture. In Blender we use transparent emissive
# surfaces instead of WebGL additive blend, so this is art review only.
impact_file=os.environ.get("PALMSTRIKE_IMPACT_JSON")
if impact_file:
    d=json.loads(pathlib.Path(impact_file).read_text())
    convert=Matrix(((1,0,0,0),(0,0,-1,0),(0,1,0,0),(0,0,0,1)))
    def convert_matrix(values):
        m=Matrix(tuple(tuple(values[col*4+row] for col in range(4)) for row in range(4)))
        return convert @ m @ convert.inverted()
    def fx_material(name,color,alpha=None,opacity=1.0,mist=False):
        mat=bpy.data.materials.new(name);mat.use_nodes=True
        nodes=mat.node_tree.nodes;nodes.clear();links=mat.node_tree.links
        out=nodes.new("ShaderNodeOutputMaterial")
        emission=nodes.new("ShaderNodeEmission")
        emission.inputs["Color"].default_value=(*color,1)
        emission.inputs["Strength"].default_value=.5 if mist else 3.8
        if alpha:
            img=alpha;tex=nodes.new("ShaderNodeTexImage");tex.image=img
            trans=nodes.new("ShaderNodeBsdfTransparent");mix=nodes.new("ShaderNodeMixShader")
            mul=nodes.new("ShaderNodeMath");mul.operation="MULTIPLY";mul.inputs[1].default_value=opacity
            links.new(tex.outputs["Alpha"],mul.inputs[0]);links.new(mul.outputs[0],mix.inputs[0])
            links.new(trans.outputs[0],mix.inputs[1]);links.new(emission.outputs[0],mix.inputs[2]);links.new(mix.outputs[0],out.inputs[0])
        else:links.new(emission.outputs[0],out.inputs[0])
        return mat
    for i,plane in enumerate(d["planes"]):
        img=bpy.data.images.new("Runtime impact alpha "+str(i),width=plane["width"],height=plane["height"],alpha=True)
        img.colorspace_settings.name="Non-Color"
        rgba=[v for alpha in plane["alpha"] for v in (1,1,1,alpha/255)]
        img.pixels.foreach_set(rgba)
        mesh=bpy.data.meshes.new("Runtime impact plane")
        mesh.from_pydata([(-1,0,-1),(1,0,-1),(1,0,1),(-1,0,1)],[],[(0,1,2,3)]);mesh.update()
        uv=mesh.uv_layers.new()
        for j,coord in enumerate(((0,0),(1,0),(1,1),(0,1))):uv.data[j].uv=coord
        mesh.materials.append(fx_material("Runtime flare "+str(i),plane["color"],img,plane["opacity"],plane.get("mist",False)))
        obj=bpy.data.objects.new("Runtime billboard "+str(i),mesh);scene.collection.objects.link(obj)
        obj.matrix_world=convert_matrix(plane["matrix"])
    coords=d["sparkGeometry"]["positions"];verts=[(coords[k],-coords[k+2],coords[k+1]) for k in range(0,len(coords),3)]
    indices=d["sparkGeometry"]["indices"] or list(range(len(verts)))
    faces=[tuple(indices[k:k+3]) for k in range(0,len(indices),3)]
    sparkmesh=bpy.data.meshes.new("Runtime spark octahedron");sparkmesh.from_pydata(verts,[],faces);sparkmesh.update()
    for i,sp in enumerate(d["sparks"]):
        mesh=sparkmesh.copy();mesh.materials.append(fx_material("Runtime spark material "+str(i),sp["color"]))
        obj=bpy.data.objects.new("Runtime spark "+str(i),mesh);scene.collection.objects.link(obj);obj.matrix_world=convert_matrix(sp["matrix"])
    if d.get("droplets"):
        coords=d["dropletGeometry"]["positions"]
        verts=[(coords[k],-coords[k+2],coords[k+1]) for k in range(0,len(coords),3)]
        indices=d["dropletGeometry"]["indices"] or list(range(len(verts)))
        faces=[tuple(indices[k:k+3]) for k in range(0,len(indices),3)]
        dropletmesh=bpy.data.meshes.new("Crimson droplet");dropletmesh.from_pydata(verts,[],faces);dropletmesh.update()
        for i,sp in enumerate(d["droplets"]):
            mesh=dropletmesh.copy();material=mat("Crimson droplet "+str(i),sp["color"],.37)
            p=material.node_tree.nodes.get("Principled BSDF");p.inputs["Emission Color"].default_value=(.06,.002,.009,1);p.inputs["Emission Strength"].default_value=.5
            mesh.materials.append(material)
            obj=bpy.data.objects.new("Crimson droplet "+str(i),mesh);scene.collection.objects.link(obj);obj.matrix_world=convert_matrix(sp["matrix"])
    lp=d["light"]["position"];bpy.ops.object.light_add(type="POINT",location=(lp[0],-lp[2],lp[1]))
    light=bpy.context.object;light.data.color=d["light"]["color"];light.data.energy=d["light"]["intensity"]*12;light.data.shadow_soft_size=.4
    cp=d["camera"];cam.location=(cp[0],-cp[2],cp[1]);aim(cam,(0,0,1.0));cam.data.lens=42
    print("Imported runtime effect",len(d["planes"]),"planes,",len(d["sparks"]),"sparks",flush=True)
scene.render.filepath=os.environ.get("PALMSTRIKE_ART_PREVIEW","/tmp/obsidian-courtyard-review.png")
bpy.ops.render.render(write_still=True)
