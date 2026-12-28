"""CPU art review of exact exported runtime forms and PBR maps.
Camera, lights, ground, atmosphere and optional avatar poses are review context,
not a gameplay screenshot. Run export_landscape.ts first."""
import bpy, pathlib, os, json, base64, math
import numpy as np
from mathutils import Matrix, Vector
data=json.loads(pathlib.Path(os.environ["PALMSTRIKE_LANDSCAPE_JSON"]).read_text())
mountain=data["kind"]=="mountain"
bpy.ops.object.select_all(action="SELECT");bpy.ops.object.delete(use_global=False)
scene=bpy.context.scene
C=Matrix(((1,0,0,0),(0,0,-1,0),(0,1,0,0),(0,0,0,1)))
def matrix(a):return C@Matrix(tuple(tuple(a[col*4+r] for col in range(4)) for r in range(4)))@C.inverted()
images=[]
for i,t in enumerate(data["textures"]):
    image=bpy.data.images.new("Runtime PBR "+str(i),width=t["width"],height=t["height"],alpha=True)
    image.colorspace_settings.name="sRGB" if t["srgb"] else "Non-Color"
    pixels=np.frombuffer(base64.b64decode(t["data"]),dtype=np.uint8).astype(np.float32)/255
    image.pixels.foreach_set(pixels);image.pack()
    images.append(image)
def material(spec,instances=True):
    m=bpy.data.materials.new(spec["name"]);m.use_nodes=True
    n=m.node_tree.nodes;l=m.node_tree.links;p=n.get("Principled BSDF")
    p.inputs["Base Color"].default_value=(*spec["color"],1)
    p.inputs["Roughness"].default_value=spec["roughness"];p.inputs["Metallic"].default_value=spec["metalness"]
    p.inputs["Emission Color"].default_value=(*spec["emissive"],1);p.inputs["Emission Strength"].default_value=spec["emissiveIntensity"]
    def mul(left,right):
        mix=n.new("ShaderNodeMixRGB");mix.blend_type="MULTIPLY";mix.inputs[0].default_value=1
        if isinstance(left,tuple):mix.inputs[1].default_value=left
        else:l.new(left,mix.inputs[1])
        if isinstance(right,tuple):mix.inputs[2].default_value=right
        else:l.new(right,mix.inputs[2])
        return mix.outputs[0]
    tint=(*spec["color"],1)
    if instances:tint=mul(tint,n.new("ShaderNodeObjectInfo").outputs["Color"])
    if spec["vertexColors"]:
        vc=n.new("ShaderNodeVertexColor");vc.layer_name="VertexColor";tint=mul(tint,vc.outputs["Color"])
    def tex(index):
        t=n.new("ShaderNodeTexImage");t.image=images[index]
        uv=n.new("ShaderNodeTexCoord");mapping=n.new("ShaderNodeVectorMath");mapping.operation="MULTIPLY"
        mapping.inputs[1].default_value=(*data["textures"][index]["repeat"],1)
        l.new(uv.outputs["UV"],mapping.inputs[0]);l.new(mapping.outputs["Vector"],t.inputs["Vector"])
        return t.outputs["Color"]
    if spec["map"]>=0:tint=mul(tint,tex(spec["map"]))
    if isinstance(tint,tuple):p.inputs["Base Color"].default_value=tint
    else:l.new(tint,p.inputs["Base Color"])
    if spec["normal"]>=0:
        normal=n.new("ShaderNodeNormalMap");normal.inputs["Strength"].default_value=spec["normalScale"]
        l.new(tex(spec["normal"]),normal.inputs["Color"]);l.new(normal.outputs["Normal"],p.inputs["Normal"])
    if spec["rough"]>=0:l.new(tex(spec["rough"]),p.inputs["Roughness"])
    return m
for batch in data["batches"]:
    g=batch["g"];co=g["position"];vertices=[(co[i],-co[i+2],co[i+1]) for i in range(0,len(co),3)]
    indices=g["index"] or list(range(len(vertices)));faces=[tuple(indices[i:i+3]) for i in range(0,len(indices),3)]
    mesh=bpy.data.meshes.new(batch["name"]);mesh.from_pydata(vertices,[],faces);mesh.update()
    if g["uv"]:
        uv=mesh.uv_layers.new(name="UVMap");u=g["uv"]
        for poly in mesh.polygons:
            for li in poly.loop_indices:
                j=mesh.loops[li].vertex_index;uv.data[li].uv=(u[2*j],u[2*j+1])
    if g["color"]:
        attr=mesh.color_attributes.new(name="VertexColor",type="FLOAT_COLOR",domain="POINT")
        col=g["color"]
        for j,item in enumerate(attr.data):item.color=(*col[3*j:3*j+3],1)
    if g["normal"]:
        no=g["normal"];mesh.normals_split_custom_set_from_vertices([(no[i],-no[i+2],no[i+1]) for i in range(0,len(no),3)])
        for p in mesh.polygons:p.use_smooth=True
    mesh.materials.append(material(batch["m"]))
    for item in batch["instances"]:
        ob=bpy.data.objects.new(batch["name"],mesh);scene.collection.objects.link(ob);ob.matrix_world=matrix(item["matrix"]);ob.color=(*item["color"],1)
# The ring circle uses the exact runtime floor maps. The outer plane
# approximates the color and relief of the existing engine terrain.
bpy.ops.mesh.primitive_circle_add(vertices=36,radius=data["ringRadius"],fill_type='NGON',location=(0,0,.004))
ring=bpy.context.object;ring.data.materials.append(material(data["floor"],False))
if not ring.data.uv_layers:ring.data.uv_layers.new(name="UVMap")
for p in ring.data.polygons:
    for li in p.loop_indices:
        x,y,z=ring.data.vertices[ring.data.loops[li].vertex_index].co
        ring.data.uv_layers.active.data[li].uv=(.5+x/10,.5+y/10)
bpy.ops.mesh.primitive_cylinder_add(vertices=36,radius=5.4,depth=.22,location=(0,0,-.115))
rim=bpy.context.object
rim.data.materials.append(material({"name":"Review rim","color":[.23,.24,.26] if mountain else [.42,.52,.47],"roughness":.88,"metalness":0,"emissive":[0,0,0],"emissiveIntensity":0,"vertexColors":False,"map":-1,"normal":-1,"rough":-1},False))
bpy.ops.mesh.primitive_plane_add(size=140,location=(0,0,-.08));ground=bpy.context.object
g=bpy.data.materials.new("Review ground");g.use_nodes=True;nodes=g.node_tree.nodes;links=g.node_tree.links;p=nodes.get("Principled BSDF")
noise=nodes.new("ShaderNodeTexNoise");noise.inputs["Scale"].default_value=90;noise.inputs["Detail"].default_value=3
r=nodes.new("ShaderNodeValToRGB");r.color_ramp.elements[0].color=(.085,.073,.067,1) if mountain else (.18,.25,.25,1)
r.color_ramp.elements[1].color=(.25,.23,.21,1) if mountain else (.45,.52,.50,1)
links.new(noise.outputs["Fac"],r.inputs[0]);links.new(r.outputs["Color"],p.inputs["Base Color"]);p.inputs["Roughness"].default_value=.92
ground.data.materials.append(g)
# Optional original VRM binaries copied verbatim as glb, manual poses.
review=os.environ.get("PALMSTRIKE_AVATAR_REVIEW")
if review:
    def avatar(file,x,y,yaw):
        before=set(bpy.data.objects);bpy.ops.import_scene.gltf(filepath=str(pathlib.Path(review)/file));added=set(bpy.data.objects)-before
        arm=next(o for o in added if o.type=='ARMATURE');bones=arm.pose.bones
        for side,sign in [('L',-1),('R',1)]:
            pre='J_Bip_'+side+'_'
            for name,child,vec in [('UpperArm','LowerArm',(sign*.23,.23,-.74)),('LowerArm','Hand',(sign*.06,.56,.76))]:
                bpy.context.view_layer.update();bone=bones[pre+name];tail=bones[pre+child].head
                old=(tail-bone.head).normalized();rot=old.rotation_difference(Vector(vec).normalized()).to_matrix().to_4x4()
                pivot=bone.head.copy();bone.matrix=Matrix.Translation(pivot)@rot@Matrix.Translation(-pivot)@bone.matrix
        root=bpy.data.objects.new("Review pose",None);scene.collection.objects.link(root)
        for o in added:
            if o.parent is None:
                world=o.matrix_world.copy();o.parent=root;o.matrix_world=world
        root.location=(x,y,0);root.rotation_euler.z=yaw;root.scale=(1.18,)*3
    avatar("dress-style.glb",-1.15,0,-math.pi*.36);avatar("space-suit.glb",1.15,0,math.pi*.36)
def aim(o,target):o.rotation_euler=(Vector(target)-o.location).to_track_quat('-Z','Y').to_euler()
def area(loc,target,energy,color,size):
    bpy.ops.object.light_add(type="AREA",location=loc);o=bpy.context.object;o.data.energy=energy;o.data.color=color;o.data.size=size;aim(o,target)
bpy.ops.object.light_add(type="SUN",location=(0,-10,12));sun=bpy.context.object;sun.data.energy=2.0 if mountain else 1.8;sun.data.angle=.18;sun.data.color=(1,.69,.53) if mountain else (1,.94,.78);aim(sun,(0,0,0))
area((-5,-7,6),(0,0,1),500,(.68,.79,1),5);area((8,10,8),(0,0,2),1200,(1,.76,.66) if mountain else (.66,.88,1),8)
scene.world.use_nodes=True;n=scene.world.node_tree.nodes;l=scene.world.node_tree.links;bg=n.get("Background")
sky=n.new("ShaderNodeTexSky");sky.sky_type="NISHITA";sky.sun_elevation=math.radians(9 if mountain else 24);sky.sun_rotation=math.radians(70 if mountain else 160);sky.altitude=.8 if mountain else 2.5
l.new(sky.outputs["Color"],bg.inputs["Color"]);bg.inputs["Strength"].default_value=.10 if mountain else .075
scene.render.engine="CYCLES";scene.cycles.device="CPU";scene.cycles.samples=20;scene.cycles.use_denoising=False
scene.render.resolution_x=1000;scene.render.resolution_y=620;scene.render.resolution_percentage=100
scene.view_settings.view_transform="AgX";scene.view_settings.exposure=.05 if mountain else -.30
bpy.ops.object.camera_add(location=(3.8,-10.1,3.4));cam=bpy.context.object;cam.data.lens=28;aim(cam,(0,4.0,2.1));scene.camera=cam
scene.render.image_settings.file_format="PNG";scene.render.filepath=os.environ["PALMSTRIKE_LANDSCAPE_PREVIEW"]
bpy.ops.render.render(write_still=True)
