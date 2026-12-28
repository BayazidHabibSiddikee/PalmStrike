"""Original, low-draw-call Dark Arena ruins. Run with Blender 4.3+ in background."""
import math
import os
import pathlib
import random
import bpy
import bmesh
from mathutils import Vector, Matrix

ROOT = pathlib.Path(__file__).resolve().parents[2]
MATERIAL = pathlib.Path(__file__).resolve().parent / ".courtyard-material"
OUT = ROOT / "public/models/obsidian-courtyard.glb"
PREVIEW = pathlib.Path(os.environ.get("PALMSTRIKE_ART_PREVIEW", "/tmp/obsidian-courtyard.png"))
rng = random.Random(42761)
bpy.ops.object.select_all(action="SELECT")
bpy.ops.object.delete(use_global=False)
scene = bpy.context.scene
scene.unit_settings.system = "METRIC"
scene.unit_settings.scale_length = 1.0
art = bpy.data.collections.new("Arena art export")
scene.collection.children.link(art)

def move_to_art(obj):
    for c in list(obj.users_collection):
        c.objects.unlink(obj)
    art.objects.link(obj)

def material(name, rgb, roughness=.8, metallic=0, emission=None):
    m = bpy.data.materials.new(name)
    m.use_nodes = True
    m.diffuse_color = (*rgb,1)
    bsdf = m.node_tree.nodes.get("Principled BSDF")
    bsdf.inputs["Base Color"].default_value = (*rgb,1)
    bsdf.inputs["Roughness"].default_value = roughness
    bsdf.inputs["Metallic"].default_value = metallic
    if emission:
        bsdf.inputs["Emission Color"].default_value = (*emission,1)
        bsdf.inputs["Emission Strength"].default_value = 2.5
    return m

stone=material("Weathered fortress stone | Poly Haven Rock Wall 09",(.48,.43,.4),.87)
nodes=stone.node_tree.nodes
links=stone.node_tree.links
bsdf=nodes.get("Principled BSDF")
for filename,slot,colorspace in [("stone-diff.jpg","Base Color","sRGB"),("stone-rough.jpg","Roughness","Non-Color")]:
    image=bpy.data.images.load(str(MATERIAL/filename))
    image.colorspace_settings.name=colorspace
    tex=nodes.new("ShaderNodeTexImage");tex.image=image
    links.new(tex.outputs["Color"],bsdf.inputs[slot])
image=bpy.data.images.load(str(MATERIAL/"stone-normal.jpg"));image.colorspace_settings.name="Non-Color"
tex=nodes.new("ShaderNodeTexImage");tex.image=image
normal=nodes.new("ShaderNodeNormalMap");normal.inputs["Strength"].default_value=.75
links.new(tex.outputs["Color"],normal.inputs["Color"]);links.new(normal.outputs["Normal"],bsdf.inputs["Normal"])
# A separate darker cut-edge material keeps the modular architecture readable.
trim=material("Chiseled basalt",(.105,.1,.115),.74,.06)
rock=material("Fractured natural rock | Poly Haven Dark Rock",(.095,.085,.095),.95)
rn=rock.node_tree.nodes;rl=rock.node_tree.links;rp=rn.get("Principled BSDF")
ri=bpy.data.images.load(str(MATERIAL/"rock-diff.jpg"));ri.colorspace_settings.name="sRGB"
rt=rn.new("ShaderNodeTexImage");rt.image=ri;rl.new(rt.outputs["Color"],rp.inputs["Base Color"])
ri=bpy.data.images.load(str(MATERIAL/"rock-normal.jpg"));ri.colorspace_settings.name="Non-Color"
rt=rn.new("ShaderNodeTexImage");rt.image=ri
rm=rn.new("ShaderNodeNormalMap");rm.inputs["Strength"].default_value=.85
rl.new(rt.outputs["Color"],rm.inputs["Color"]);rl.new(rm.outputs["Normal"],rp.inputs["Normal"])
bronze=material("Aged bronze",(.29,.16,.065),.45,.77)
iron=material("Soot-black iron",(.06,.045,.045),.64,.55)
ember=material("Ember glass",(.85,.17,.035),.43,.03,(1,.12,.015))

# All transforms are within the decorative area well outside the playable ring.
piece_groups={}
def finish(obj,mat,sector,bevel=0):
    obj.data.materials.append(mat)
    if bevel>0:
        mod=obj.modifiers.new("Chipped soft edges","BEVEL");mod.width=bevel;mod.segments=1
        mod.limit_method="ANGLE"
        bpy.context.view_layer.objects.active=obj
        bpy.ops.object.modifier_apply(modifier=mod.name)
    # UVs from object-local planar projection. Tiled albedo/rough/normal align.
    if mat in (stone,rock):
        mesh=obj.data
        if not mesh.uv_layers: mesh.uv_layers.new(name="StoneUV")
        uv=mesh.uv_layers.active.data
        for poly in mesh.polygons:
            n=poly.normal;axis=max(range(3),key=lambda a:abs(n[a]))
            for li in poly.loop_indices:
                v=mesh.vertices[mesh.loops[li].vertex_index].co
                u,w=((v.y,v.z) if axis==0 else (v.x,v.z) if axis==1 else (v.x,v.y))
                scale=1.2 if mat==stone else 2.4
                uv[li].uv=(u/scale,w/scale)
    move_to_art(obj)
    piece_groups.setdefault((sector,mat.name),[]).append(obj)
    return obj

def transform(local,center,theta):
    return Vector((center[0]+math.cos(theta)*local[0]-math.sin(theta)*local[1],
                   center[1]+math.sin(theta)*local[0]+math.cos(theta)*local[1],local[2]))

def box(name,center,theta,loc,dims,mat,sector,bevel=.035,rz=0):
    bpy.ops.mesh.primitive_cube_add(size=1,location=transform(loc,center,theta))
    o=bpy.context.object;o.name=name;o.dimensions=dims
    bpy.ops.object.transform_apply(location=False,rotation=False,scale=True)
    o.rotation_euler.z=theta+rz
    return finish(o,mat,sector,bevel)

def cylinder(name,center,theta,loc,r,depth,mat,sector,vertices=12,r2=None,bevel=.02):
    bpy.ops.mesh.primitive_cone_add(vertices=vertices,radius1=r,radius2=r if r2 is None else r2,
                                   depth=depth,location=transform(loc,center,theta))
    o=bpy.context.object;o.name=name;o.rotation_euler.z=theta
    return finish(o,mat,sector,bevel)

def wedge(name,center,theta,a,b,inner,outer,spring,sector):
    verts=[]
    for y in (-.59,.59):
        for radius,ang in [(inner,a),(outer,a),(outer,b),(inner,b)]:
            verts.append((radius*math.cos(ang),y,spring+radius*math.sin(ang)))
    faces=[(0,1,2,3),(4,7,6,5),(0,4,5,1),(1,5,6,2),(2,6,7,3),(3,7,4,0)]
    mesh=bpy.data.meshes.new(name);mesh.from_pydata(verts,[],faces);mesh.update()
    bm=bmesh.new();bm.from_mesh(mesh);bmesh.ops.recalc_face_normals(bm,faces=bm.faces);bm.to_mesh(mesh);bm.free()
    o=bpy.data.objects.new(name,mesh);scene.collection.objects.link(o)
    bpy.ops.object.select_all(action="DESELECT");o.select_set(True);bpy.context.view_layer.objects.active=o
    o.location=(center[0],center[1],0);o.rotation_euler.z=theta
    return finish(o,stone,sector,.025)

# Four original monumental open arches. Their inward edge stays beyond 12 m.
for sector in range(4):
    a=sector*math.pi/2
    center=(14.8*math.cos(a),14.8*math.sin(a))
    theta=a-math.pi/2
    for side in (-1,1):
        x=side*2.27
        box("Wide foundation",center,theta,(x,0,.18),(2.03,2.03,.36),trim,sector,.065)
        box("Plinth shoulder",center,theta,(x,0,.49),(1.69,1.69,.26),stone,sector,.055)
        for row in range(5):
            box("Weathered pier course",center,theta,(x,0,.78+row*.44),(1.22+(.035 if row%2 else 0),1.2,.425),stone,sector,.045)
        box("Capstone",center,theta,(x,0,2.98),(1.57,1.47,.24),trim,sector,.055)
        box("Bronze face band",center,theta,(x,-.619,1.8),(.95,.08,.16),bronze,sector,.015)
        box("Emissive seal",center,theta,(x,-.67,2.42),(.26,.11,.55),ember,sector,.03)
        # Decorative lantern pedestal, separate from arena gameplay lights.
        bx=x+side*.95
        cylinder("Lantern base",center,theta,(bx,-1.1,.23),.38,.46,trim,sector,8)
        cylinder("Lantern stem",center,theta,(bx,-1.1,.84),.17,.85,bronze,sector,8,.25)
        cylinder("Lantern rim",center,theta,(bx,-1.1,1.35),.34,.22,iron,sector,12,.48)
        cylinder("Glowing ember bowl",center,theta,(bx,-1.1,1.48),.31,.08,ember,sector,12)
    steps=13
    for i in range(steps):
        aa=i*math.pi/steps+.012; bb=(i+1)*math.pi/steps-.012
        wedge("Vault voussoir",center,theta,aa,bb,1.70,2.32,3.06,sector)
    box("Arch crown",center,theta,(0,0,5.49),(1.08,1.37,.35),trim,sector,.09)
    # Small crown relief and metal inlay, original decorative design.
    box("Crown tablet",center,theta,(0,-.735,5.47),(.72,.12,.20),bronze,sector,.02)

# Overflowing ruined perimeter walls behind the gates; broken top silhouette.
for sector in range(4):
    a=sector*math.pi/2+math.pi/4
    center=(18.4*math.cos(a),18.4*math.sin(a));theta=a-math.pi/2
    box("Wall stone base",center,theta,(0,0,.22),(9.5,1.85,.44),trim,sector,.08)
    for col in range(7):
        height=[4,5,4,5,3,4,5][col]
        for row in range(height):
            x=(col-3)*1.30+(.10 if row%2 else -.10)
            box("Broken wall course",center,theta,(x,0,.69+row*.51),(1.25,1.35,.49),stone,sector,.045,rz=rng.uniform(-.018,.018))
        if col%2==0:
            box("Broken cap",center,theta,((col-3)*1.30,0,.58+height*.51),(1.29,1.53,.19),trim,sector,.06)
    # Taller buttress structures at wall edges.
    for side in (-1,1):
        x=side*4.5
        box("Buttress plinth",center,theta,(x,0,.30),(1.65,1.82,.6),trim,sector,.06)
        for row in range(6):
            box("Buttress course",center,theta,(x,0,.82+row*.51),(1.28,1.52,.49),stone,sector,.04)
        box("Weathered buttress cap",center,theta,(x,0,3.75),(1.55,1.75,.26),trim,sector,.07)

# Irregular faceted basalt outcrops + smaller rubble from the abandoned walls.
for i in range(30):
    a=i*math.tau/30+rng.uniform(-.035,.035)
    r=rng.uniform(21.0,25.0)
    sector=int(a%math.tau/(math.pi/2))
    h=rng.uniform(2.6,7.2);base=rng.uniform(.7,1.65)
    # Irregular strata and chipped, asymmetrical edges rather than simple cones.
    sides=rng.choice([6,7,8]); verts=[]; levels=[0,.15,.42,.73,1]
    shift=rng.uniform(-.27,.27)
    for level in levels:
        for k in range(sides):
            ang=k*math.tau/sides
            radius=base*(1-.26*level)*rng.uniform(.72,1.22)
            xx=radius*math.cos(ang)+shift*level
            yy=radius*math.sin(ang)+.13*level
            zz=h*level+(rng.uniform(-.19,.19)*h if level==1 else rng.uniform(-.06,.06)*h if level>0 else 0)
            verts.append((xx,yy,zz))
    faces=[tuple(reversed(range(sides))),tuple(range(4*sides,5*sides))]
    for row in range(4):
        for k in range(sides):
            j=(k+1)%sides
            faces.extend([(row*sides+k,row*sides+j,(row+1)*sides+j),
                          (row*sides+k,(row+1)*sides+j,(row+1)*sides+k)])
    mesh=bpy.data.meshes.new("Stratified basalt");mesh.from_pydata(verts,[],faces);mesh.update()
    bm=bmesh.new();bm.from_mesh(mesh);bmesh.ops.recalc_face_normals(bm,faces=bm.faces);bm.to_mesh(mesh);bm.free()
    ob=bpy.data.objects.new("Stratified basalt outcrop",mesh);scene.collection.objects.link(ob)
    bpy.ops.object.select_all(action="DESELECT");ob.select_set(True);bpy.context.view_layer.objects.active=ob
    ob.location=(r*math.cos(a),r*math.sin(a),-.08);ob.rotation_euler.z=a
    finish(ob,rock,sector,.025)
for sector in range(4):
    for i in range(14):
        a=sector*math.pi/2+rng.uniform(.22,1.34);r=rng.uniform(11.3,13.1)
        size=rng.uniform(.20,.7)
        bpy.ops.mesh.primitive_ico_sphere_add(subdivisions=2,radius=size,location=(r*math.cos(a),r*math.sin(a),size*.35))
        o=bpy.context.object;o.name="Fallen basalt rubble";
        for v in o.data.vertices: v.co *= rng.uniform(.82,1.18)
        o.scale=(rng.uniform(.8,1.5),rng.uniform(.8,1.5),rng.uniform(.45,.9))
        bpy.ops.object.transform_apply(location=False,rotation=False,scale=True)
        finish(o,rock,sector)

# Batch by sector/material to keep under a conservative draw-call budget.
for (sector,matname),pieces in piece_groups.items():
    bpy.ops.object.select_all(action="DESELECT")
    for obj in pieces: obj.select_set(True)
    bpy.context.view_layer.objects.active=pieces[0]
    bpy.ops.object.join()
    bpy.context.object.name=f"Courtyard_{sector}_{matname.split(' | ')[0].replace(' ','_')}"
# Freeze transforms for portable glTF; preserve placement.
bpy.ops.object.select_all(action="DESELECT")
for obj in art.objects:
    if obj.type=="MESH":obj.select_set(True)
bpy.context.view_layer.objects.active=next(o for o in art.objects if o.type=="MESH")
bpy.ops.object.transform_apply(location=True,rotation=True,scale=True)
# Selected export excludes the review-only environment, lights and camera.
OUT.parent.mkdir(exist_ok=True)
bpy.ops.export_scene.gltf(filepath=str(OUT),export_format="GLB",use_selection=True,export_yup=True,export_cameras=False,export_lights=False,export_materials="EXPORT",export_image_format="AUTO",export_apply=True)
print("EXPORTED",OUT,OUT.stat().st_size,flush=True)
for obj in art.objects:
    obj.data.calc_loop_triangles()
print("MESH_BATCHES",len(art.objects),"TRIANGLES",sum(len(o.data.loop_triangles) for o in art.objects),flush=True)
# Actual Blender lighting review, independent of the web runtime. Never exported.
ground_mat=material("Review ground only",(.105,.075,.07),.91)
bpy.ops.mesh.primitive_plane_add(size=80,location=(0,0,-.13));bpy.context.object.data.materials.append(ground_mat)
ring_mat=material("Review ring only",(.15,.14,.165),.75)
bpy.ops.mesh.primitive_cylinder_add(vertices=8,radius=5.2,depth=.22,location=(0,0,-.11));bpy.context.object.data.materials.append(ring_mat)
def aim(obj,target):
    obj.rotation_euler=(Vector(target)-obj.location).to_track_quat("-Z","Y").to_euler()
def lamp(name,loc,target,energy,color,size):
    bpy.ops.object.light_add(type="AREA",location=loc);l=bpy.context.object;l.name=name;l.data.energy=energy;l.data.color=color;l.data.shape="DISK";l.data.size=size;aim(l,target)
lamp("Amber key",(3,-10,12),(0,10,2),2800,(1,.55,.27),10)
lamp("Cool skylight",(-12,7,14),(0,0,1),2400,(.48,.57,1),13)
lamp("Gate rim",(8,16,8),(0,0,2),1800,(1,.26,.08),7)
scene.world.color=(.11,.085,.1)
scene.render.engine="CYCLES";scene.cycles.device="CPU";scene.cycles.samples=20
scene.cycles.use_denoising=False
scene.render.resolution_x=1000;scene.render.resolution_y=620;scene.render.resolution_percentage=100
scene.view_settings.view_transform="AgX"
scene.render.image_settings.file_format="PNG"
bpy.ops.object.camera_add(location=(8,-11,4.2));cam=bpy.context.object
cam.data.lens=30;aim(cam,(0,8,2.5));scene.camera=cam
scene.render.filepath=str(PREVIEW)
if os.environ.get("PALMSTRIKE_SKIP_RENDER")!="1":
    bpy.ops.render.render(write_still=True)
    print("RENDERED",PREVIEW,flush=True)
