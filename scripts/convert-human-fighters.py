"""Offline Blender 4.3 conversion of pinned MIT Rocketbox avatar assets.
Usage: blender -b --factory-startup --python scripts/convert-human-fighters.py -- INPUT_DIR OUTPUT_DIR
INPUT_DIR must contain exact sources (see assets/human-fighters/SOURCES.sha256).
Run scripts/prepare-human-fighter-textures.py first using Pillow.
No network, pose clips, shape keys or external image references are exported.
"""
import bpy
import json, struct, sys, hashlib
from pathlib import Path
from mathutils import Vector

root, output = map(lambda s: Path(s).resolve(), sys.argv[sys.argv.index('--')+1:])
output.mkdir(parents=True, exist_ok=True)
manifest = Path(__file__).resolve().parent.parent / 'assets/human-fighters/SOURCES.sha256'
for row in manifest.read_text().splitlines():
    if not row: continue
    expected, name = row.split('  ', 1)
    assert hashlib.sha256((root / name).read_bytes()).hexdigest() == expected, name

source_url = 'https://github.com/microsoft/Microsoft-Rocketbox/tree/0943055db6ec570bcef9f2c8b41c9e5467c808f9/Assets/Avatars/Professions/'
meta_license = 'https://github.com/microsoft/Microsoft-Rocketbox/blob/0943055db6ec570bcef9f2c8b41c9e5467c808f9/LICENSE.md'
notice = 'Copyright (c) 2020 Microsoft; distributed under MIT. See MICROSOFT-ROCKETBOX-LICENSE.txt.'
base_bones = {'hips':'Pelvis','spine':'Spine','chest':'Spine1','upperChest':'Spine2','neck':'Neck','head':'Head'}
for s, prefix in [('left','L'), ('right','R')]:
    for name, bone in [('Shoulder','Clavicle'), ('UpperArm','UpperArm'), ('LowerArm','Forearm'), ('Hand','Hand'), ('UpperLeg','Thigh'), ('LowerLeg','Calf'), ('Foot','Foot'), ('Toes','Toe0')]:
        base_bones[s+name]=prefix+' '+bone
    for name, suffix in [('ThumbMetacarpal','0'), ('ThumbProximal','01'), ('ThumbDistal','02')]:
        base_bones[s+name]=prefix+' Finger'+suffix
    for i, digit in enumerate(['Index','Middle','Ring','Little'],1):
        for name, suffix in [('Proximal',''),('Intermediate','1'),('Distal','2')]:
            base_bones[s+digit+name]=prefix+' Finger'+str(i)+suffix

for model, name, out_name in [('Sports_Male_04','Atlas','atlas'),('Sports_Female_02','Nyra','nyra')]:
    bpy.ops.wm.read_factory_settings(use_empty=True)
    folder = root / model
    bpy.ops.import_scene.fbx(filepath=str(folder / 'Export' / (model+'.fbx')),use_image_search=False, use_anim=False)
    arm = next(o for o in bpy.data.objects if o.type == 'ARMATURE')
    mesh = next(o for o in bpy.data.objects if o.type == 'MESH')
    assert len([o for o in bpy.data.objects if o.type == 'MESH']) == 1
    assert all('Bip01 '+n in arm.data.bones for n in base_bones.values())
    # Normalize the source A-pose to a straight T-pose in armature space.
    # Source +Y is anatomical left; Blender -Y faces front, producing VRM +Z.
    for prefix, sign in [('L',1),('R',-1)]:
        for bone, child in [('UpperArm','Forearm'),('Forearm','Hand')]:
            p=arm.pose.bones[f'Bip01 {prefix} {bone}']
            c=arm.pose.bones[f'Bip01 {prefix} {child}']
            bpy.context.view_layer.update()
            direction=(c.head-p.head).normalized()
            target=Vector((0,sign,0))
            delta=direction.rotation_difference(target).to_matrix().to_4x4()
            mat=delta @ p.matrix
            mat.translation=p.head
            p.matrix=mat
            bpy.context.view_layer.update()
    # Bake the changed bind pose into the skin, then rest the skeleton.
    bpy.context.view_layer.objects.active=mesh
    mod=next(m for m in mesh.modifiers if m.type=='ARMATURE')
    bpy.ops.object.modifier_apply(modifier=mod.name)
    bpy.context.view_layer.objects.active=arm
    bpy.ops.object.mode_set(mode='POSE')
    bpy.ops.pose.armature_apply(selected=False)
    bpy.ops.object.mode_set(mode='EDIT')
    # Required VRM human-bone hierarchy: hips→legs, upperChest→shoulders.
    # Reparent without changing armature-space bind transforms.
    for s in ['L','R']:
        for child, parent in [('Thigh','Pelvis'),('Clavicle','Spine2')]:
            b=arm.data.edit_bones[f'Bip01 {s} {child}']; b.use_connect=False
            b.parent=arm.data.edit_bones['Bip01 '+parent]
    bpy.ops.object.mode_set(mode='OBJECT')
    mod=mesh.modifiers.new('Armature','ARMATURE'); mod.object=arm
    bpy.context.view_layer.update()

    # Use explicit PBR nodes; resize to mobile-friendly 1024px color, 512px
    # tangent-space normal texture. Hair uses a bounded alpha mask, not blend.
    for mat in mesh.data.materials:
        mat.use_nodes=True
        nodes=mat.node_tree.nodes; nodes.clear(); links=mat.node_tree.links
        bsdf=nodes.new('ShaderNodeBsdfPrincipled'); out=nodes.new('ShaderNodeOutputMaterial')
        links.new(bsdf.outputs['BSDF'],out.inputs['Surface'])
        bsdf.inputs['Metallic'].default_value=0.0
        bsdf.inputs['Roughness'].default_value=0.72 if '_body' in mat.name else .65
        part=mat.name.split('_')[-1]
        image=nodes.new('ShaderNodeTexImage')
        image.image=bpy.data.images.load(str(folder/'Prepared'/(mat.name+('_color.png' if part=='opacity' else '_color.jpg'))),check_existing=False)
        image.image.alpha_mode='STRAIGHT'
        image.image.pack()
        links.new(image.outputs['Color'],bsdf.inputs['Base Color'])
        if part=='opacity':
            links.new(image.outputs['Alpha'],bsdf.inputs['Alpha'])
            # Export an alpha mask to avoid sorting artifacts on hair cards.
            mat.surface_render_method='DITHERED'
            mat.alpha_threshold=0.5
            mat.use_backface_culling=False
        else:
            tex=nodes.new('ShaderNodeTexImage'); tex.image=bpy.data.images.load(str(folder/'Prepared'/(mat.name+'_normal.png')),check_existing=False)
            tex.image.colorspace_settings.name='Non-Color'; tex.image.pack()
            normal=nodes.new('ShaderNodeNormalMap'); normal.inputs['Strength'].default_value=0.65
            links.new(tex.outputs['Color'],normal.inputs['Color']); links.new(normal.outputs['Normal'],bsdf.inputs['Normal'])
    # Source biped has one mesh. Keep only its mesh and armature, not footsteps.
    bpy.ops.object.select_all(action='DESELECT'); mesh.select_set(True); arm.select_set(True)
    bpy.context.view_layer.objects.active=mesh
    tmp=output/(out_name+'.glb')
    bpy.ops.export_scene.gltf(filepath=str(tmp),export_format='GLB',use_selection=True,export_animations=False,export_morph=False,export_image_format='JPEG',export_image_quality=87,export_yup=True,export_extras=False,export_all_influences=False)
    # Add valid VRM 1 humanoid metadata to the self-contained GLB.
    raw=tmp.read_bytes(); jsize,jtype=struct.unpack_from('<II',raw,12); assert jtype==0x4e4f534a
    doc=json.loads(raw[20:20+jsize]); binary=raw[20+jsize:]
    node_ids={n.get('name'):i for i,n in enumerate(doc['nodes'])}
    human={key:{'node':node_ids['Bip01 '+bone]} for key,bone in base_bones.items()}
    doc['asset']['copyright']=notice
    doc.setdefault('extensionsUsed',[]).append('VRMC_vrm')
    doc.setdefault('extensions',{})['VRMC_vrm']={
        'specVersion':'1.0','meta':{'name':name,'version':'1.0','authors':['Microsoft Rocketbox','PalmStrike Studio (conversion)'],'copyrightInformation':notice,'contactInformation':source_url+model,'references':[source_url+model,meta_license],'licenseUrl':'https://vrm.dev/licenses/1.0/','otherLicenseUrl':meta_license,'avatarPermission':'everyone','allowExcessivelyViolentUsage':True,'commercialUsage':'corporation','creditNotation':'required','allowRedistribution':True,'modification':'allowModificationRedistribution'},
        'humanoid':{'humanBones':human}}
    # Blender can use BLEND/DITHER depending export version; preserve a mask for hair.
    for m in doc.get('materials',[]):
        if m.get('name','').endswith('_opacity'):
            m['alphaMode']='MASK'; m['alphaCutoff']=0.4; m['doubleSided']=True
    # Retain embedded JPEG/PNG buffers only, no external URIs.
    assert all('uri' not in b for b in doc['buffers']) and all('bufferView' in i for i in doc['images'])
    j=json.dumps(doc,separators=(',',':')).encode(); j+=b' ' * (-len(j)%4)
    final=struct.pack('<4sII',b'glTF',2,20+len(j)+len(binary))+struct.pack('<II',len(j),0x4e4f534a)+j+binary
    target=output/(out_name+'.vrm'); target.write_bytes(final);tmp.unlink()
    print('VRM',name,'bytes',len(final),'sha256',hashlib.sha256(final).hexdigest(),'triangles',sum(doc['accessors'][p['indices']]['count']//3 for m in doc['meshes'] for p in m['primitives']),'images',len(doc['images']))
