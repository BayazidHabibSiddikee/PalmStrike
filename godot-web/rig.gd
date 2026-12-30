extends Node3D
# Lab-only procedural character. IK targets are independent of tracking provider.
var sk: Skeleton3D
var targets := {}
var poles := {}
var tips := {}
var goal := {}
var chains := {}
var mode := "GUARD"
var elapsed := 0.0
var duration := 0.0
var charge := 0
var tracked_at := -100000
var tracking := false
var tracking_goals := {}
var pose_seen := {}
var lab_socket: WebSocketPeer
var lab_url := ""
var pending_pose_ack := -1
var pending_action_ack := -1
var lab_kick_reported := false
var lab_last_activity := 0
var lab_started := 0
var lab_actions := 0
var lab_poses := 0
var lab_stale_reported := false
var lab_frame_ms: Array[float] = []
var lab_frame_tick := 0
var lab_low := false
var render_budget=preload("res://render_budget.gd").new()
var render_fill: OmniLight3D
var web_quality_callback
var web_pressure_callback
var frame_window:Array[float]=[]
var frame_last_us:=0
var frame_window_start:=0
var frame_ignore_until:=0
var camera_pressure:=0.0
var camera_pressure_at:=0
var render_level:=0
var finger_applied:Dictionary={}

var last_packet := -1
var last_action_packet := -1
var js_callback
var web_online_callback
const ARENA_VISUALS = {"mountain_dojo":[5,2767720,14261148,12160406,16765122,2.5,22,4602884],"sky_shrine":[5,1989762,12445424,10670812,16774620,2.75,20,2949448],"dark_arena":[5.2,1183002,6039072,3873305,16749145,2.9,46,6812688],"amber_aqueduct":[5.2,6522009,16764299,14003072,16767643,3.2,26,13458472],"frostbell_monastery":[5.2,1322578,10139599,8494002,11785983,2.4,29,10116628]}
var arena_fallback: MeshInstance3D
var arena_sun: DirectionalLight3D
var arena_environment: Environment
var arena_root: Node3D
var web_arena_callback
var arena_generation := 0
var arena_current := ""
var arena_loading := ""
var arena_failed := ""
var arena_retry_at := 0
var arena_attempts := 0
var arena_dir := ""
var arena_test := false
var arena_test_index := 0
var arena_test_proof := ""
var arena_test_wait := 0
var arena_test_busy := false
var online_mode := false
var online_seq := -1
var online_status := "Practice"
var online_arena := ""
var online_round := 1
var online_countdown := 0
var online_phase := "lobby"
var online_score := [0,0]
var online_match := ""
var online_target := Vector3.ZERO
var online_yaw := 0.0
var online_target_progress := 0.0
var online_orbs := {}
var online_impact := []
var online_event_max := 0
var online_impact_count := 0
var online_spell_mesh: SphereMesh
var online_spell_materials := []
var measurements := {}
var label: Label
var camera: Camera3D
var frame_count := 0
var test_mode := false
var proof_dir := ""
var fixture_packet := ""
var proof_stage := 0
var proof_frame_times: Array[float] = []
var proof_last_frame := 0
var proof_busy := false
var vrm_mode := false
var model_anchors := {}
var model_scales := {}
var lab_anchors := {}
var finger_joints := []
var finger_fixture := {}
var finger_curls := {}
var finger_blends := {}
var queued_action := {}
const ACTION_MAX_AGE_MS = 350
const ACTION_BUFFER_MS = 140
var visual_root: Node3D
var chest_index := -1
var chest_rest := Quaternion.IDENTITY
var hit_timer := 0.0
var hit_strength := 0.0
var walk_velocity := Vector3.ZERO
var gait_phase := 0.0
var motion_seq := -1
var motion_expire := -1
var motion_axis := Vector2.ZERO
var mobile_ui: Node2D
var mobile_test := false
var mobile_stage := 0
var mobile_frame := 0
var mobile_start := Vector3.ZERO
var mobile_proof := ""
var movement_test := false
var movement_stage := 0
var movement_frame := 0
var movement_start := Vector3.ZERO
var measured_lift := 0.0
var duel_mode := false
var duel_test := false
var duel_practice := false
var duel_owner: Node3D
var duel_id := 0
var rival: Node3D
var fight
var duel_spacing := 0.75
var last_combat_text := "Ready"
var previous_endpoint = null
var projectiles := []
var opponent_wait := 1.5
var duel_test_stage := 0
var duel_proof := ""
var duel_proof_taken := false
var test_phase := 0
var test_start := 0
var failures: Array[String] = []
const REST := {
 "left_arm":Vector3(-0.40,1.47,-0.38),"right_arm":Vector3(0.40,1.47,-0.38),
 "left_leg":Vector3(-0.16,0.13,0.05),"right_leg":Vector3(0.16,0.13,0.05)}
const CAMERA_TIMEOUT_MS = 350
func _ready():
 test_mode = duel_id==0 and "--test" in OS.get_cmdline_user_args()
 if duel_id==0:
  duel_test="--duel-test" in OS.get_cmdline_user_args()
  duel_practice="--duel-practice" in OS.get_cmdline_user_args()
  movement_test="--movement-test" in OS.get_cmdline_user_args()
  mobile_test="--mobile-test" in OS.get_cmdline_user_args()
  duel_mode=duel_test or duel_practice or movement_test or mobile_test or OS.has_feature("android") or OS.has_feature("web") or "--mobile-preview" in OS.get_cmdline_user_args() or "--duel" in OS.get_cmdline_user_args()
 var vrm_path := ""
 for arg in OS.get_cmdline_user_args():
  if arg.begins_with("--vrm="): vrm_path=arg.trim_prefix("--vrm=")
  if arg.begins_with("--render-proof="): proof_dir=arg.trim_prefix("--render-proof=")
  if arg.begins_with("--fixture-packet="): fixture_packet=arg.trim_prefix("--fixture-packet=")
  if arg.begins_with("--lab-socket="): lab_url=arg.trim_prefix("--lab-socket=")
  if arg=="--lab-low": lab_low=true
  if arg.begins_with("--mobile-proof="): mobile_proof=arg.trim_prefix("--mobile-proof=")
  if arg.begins_with("--arena-dir="): arena_dir=arg.trim_prefix("--arena-dir=")
  if arg.begins_with("--arena-proof="): arena_test_proof=arg.trim_prefix("--arena-proof=")
  if arg=="--arena-test": arena_test=true
  if arg.begins_with("--duel-proof="): duel_proof=arg.trim_prefix("--duel-proof=")
 if vrm_path.is_empty() and (OS.has_feature("android") or OS.has_feature("web") or mobile_test or (duel_owner!=null and duel_owner.mobile_test)) and FileAccess.file_exists("res://assets/private/space-suit.vrm"):
  vrm_path="res://assets/private/space-suit.vrm"
 visual_root=Node3D.new()
 visual_root.name="FighterVisual"
 add_child(visual_root)
 if not vrm_path.is_empty():
  if not load_vrm(vrm_path):
   push_error("VRM import/mapping failed")
   get_tree().quit(2)
   return
 else:
  sk = Skeleton3D.new()
  sk.name = "Humanoid"
  visual_root.add_child(sk)
  var root = bone("hips",-1,Vector3(0,0.94,0))
  var chest = bone("chest",root,Vector3(0,0.36,0))
  chest_index=chest
  var head = bone("head",chest,Vector3(0,0.36,0))
  attach_shape(root,Vector3(0,0.04,0),Vector3(0.42,0.27,0.29),Color("#283746"))
  attach_shape(chest,Vector3(0,0.08,0),Vector3(0.52,0.45,0.30),Color("#456b83"))
  attach_shape(head,Vector3(0,0.05,0),Vector3(0.27,0.30,0.25),Color("#bd9478"))
  for side in ["left","right"]:
   var s = -1.0 if side == "left" else 1.0
   limb(side+"_arm",chest,Vector3(s*0.31,0.18,0),0.32,0.32,0.12,Color("#567f99"))
   limb(side+"_leg",root,Vector3(s*0.16,0,0),0.41,0.41,0.15,Color("#354c60"))
 sk.reset_bone_poses()
 if chest_index>=0: chest_rest=sk.get_bone_rest(chest_index).basis.get_rotation_quaternion()
 for k in REST:
  goal[k] = REST[k]
  targets[k].position = mapped_goal(k,REST[k])
 sk.skeleton_updated.connect(_measure)
 if duel_id==1: return
 stage()
 if not arena_test and not arena_dir.is_empty() and not OS.has_feature("web"):
  request_arena("mountain_dojo")
 if duel_mode:
  fight=preload("res://duel_rules.gd").new()
  duel_owner=self
  rival=load("res://rig.gd").new()
  rival.duel_id=1
  rival.duel_owner=self
  add_child(rival)
  if rival.sk==null:
   get_tree().quit(2)
   return
  var arm_scale: float=model_scales.get("right_arm",1.0)
  duel_spacing=0.76*arm_scale
  rival.position=Vector3(0,0,-duel_spacing)
  rival.rotation.y=PI
  add_marker(self,Color("#ef545b"))
  add_marker(rival,Color("#57baff"))
  third_person()
  if OS.has_feature("android") or mobile_test or "--mobile-preview" in OS.get_cmdline_user_args():
   make_mobile_ui()
 if OS.has_feature("web"):
  js_callback=JavaScriptBridge.create_callback(_on_js_packet)
  JavaScriptBridge.get_interface("window").palmstrikeRigAction=js_callback
  web_online_callback=JavaScriptBridge.create_callback(_on_js_online)
  JavaScriptBridge.get_interface("window").palmstrikeRigOnline=web_online_callback
  web_arena_callback=JavaScriptBridge.create_callback(_on_web_arena)
  JavaScriptBridge.get_interface("window").palmstrikeArenaBytes=web_arena_callback
  web_quality_callback=JavaScriptBridge.create_callback(_on_web_quality)
  web_pressure_callback=JavaScriptBridge.create_callback(_on_web_pressure)
  JavaScriptBridge.get_interface("window").palmstrikeRigQuality=web_quality_callback
  JavaScriptBridge.get_interface("window").palmstrikeRigPressure=web_pressure_callback
  if lab_low: render_budget.set_mode("Smooth")
  apply_render_level(render_budget.level)
  request_arena("mountain_dojo")
  JavaScriptBridge.get_interface("window").palmstrikeRigReady=true
  lab_send({"kind":"ready","vrm":vrm_mode,"duel":duel_mode})
 if not lab_url.is_empty():
  if not lab_url.begins_with("ws://127.0.0.1:"):
   push_error("Lab relay must be loopback")
   get_tree().quit(5)
   return
  lab_socket=WebSocketPeer.new()
  lab_socket.inbound_buffer_size=8192
  lab_socket.outbound_buffer_size=8192
  if lab_socket.connect_to_url(lab_url)!=OK:
   push_error("Lab relay connection failed")
   get_tree().quit(5)
   return
  lab_started=Time.get_ticks_msec()
func _on_js_packet(args: Array):
 if args.size()==1 and args[0] is String: receive_packet(args[0])
func receive_packet(raw: String) -> bool:
 if raw.length()>512: return false
 var p=JSON.parse_string(raw)
 if not p is Dictionary: return false
 if lab_socket!=null:
  # Loopback sender and receiver share the system clock. Account for the
  # time between browser enqueue and native receipt, not just source age.
  var capture=p.get("capture_unix_ms")
  if not finite_number(capture) or not finite_number(p.get("age_ms")): return false
  var transit_age=Time.get_unix_time_from_system()*1000.0-float(capture)
  if transit_age< -25.0 or transit_age>CAMERA_TIMEOUT_MS: return false
  p.age_ms=maxf(float(p.age_ms),maxf(0.0,transit_age))
 if p.get("kind")=="motion": return receive_motion_packet(p)
 if p.get("kind")=="pose": return receive_pose_packet(p)
 return receive_action_packet(JSON.stringify(p))
func finite_number(v: Variant) -> bool:
 return (v is int or v is float) and is_finite(float(v))
func valid_wrist(p: Variant) -> bool:
 return p==null or (p is Array and p.size()==2 and finite_number(p[0]) and finite_number(p[1]) and p[0]>=0 and p[0]<=1 and p[1]>=0 and p[1]<=1)
func valid_curls(p: Variant) -> bool:
 if p==null: return true
 if not p is Array or p.size()!=5: return false
 for v in p:
  if not finite_number(v) or v<0 or v>1: return false
 return true
func receive_pose_packet(p: Dictionary) -> bool:
 var seq=p.get("seq")
 var age=p.get("age_ms")
 if p.get("v")!=1 or not finite_number(seq) or seq!=floor(seq) or seq<=last_packet or seq>9007199254740991: return false
 if not finite_number(age) or age<0 or age>CAMERA_TIMEOUT_MS: return false
 if not p.has("left") or not p.has("right") or not valid_wrist(p.left) or not valid_wrist(p.right): return false
 for side in ["left","right"]:
  var curls=p.get(side+"_curls")
  if not valid_curls(curls) or (p[side]==null and curls!=null): return false
 last_packet=int(seq)
 tracked_at=Time.get_ticks_msec()-int(age)
 for side in ["left","right"]:
  var k=side+"_arm"
  var pt=p[side]
  if pt==null:
   tracking_goals.erase(k)
   pose_seen.erase(k)
   finger_curls.erase(side)
  else:
   # Intentionally fixed guard depth: a single 2D image cannot give metric z.
   # Bound to each shoulder's reachable neighborhood, never cross wrists.
   var nominal=0.28 if side=="left" else 0.72
   var x=REST[k].x+clampf((float(pt[0])-nominal)*0.45,-0.14,0.14)
   var y=REST[k].y+clampf((0.5-float(pt[1]))*0.52,-0.22,0.22)
   tracking_goals[k]=Vector3(x,y,REST[k].z)
   pose_seen[k]=tracked_at
   var curls=p.get(side+"_curls")
   if curls==null: finger_curls.erase(side)
   else: finger_curls[side]=curls
 tracking=not tracking_goals.is_empty()
 if not tracking:
  queued_action.clear()
  if duel_mode:
   motion_axis=Vector2.ZERO
   motion_expire=-1
 pending_pose_ack=int(seq)
 lab_poses+=1
 lab_last_activity=Time.get_ticks_msec()
 if tracking: lab_stale_reported=false
 return true
func lab_send(msg: Dictionary):
 if OS.has_feature("web") and duel_id==0:
  var window=JavaScriptBridge.get_interface("window")
  if window.palmstrikeRigReport!=null:
   window.palmstrikeRigReport(JSON.stringify(msg))
 if lab_socket!=null and lab_socket.get_ready_state()==WebSocketPeer.STATE_OPEN:
  lab_socket.send_text(JSON.stringify(msg))
func poll_lab():
 if lab_socket==null: return
 lab_socket.poll()
 var status=lab_socket.get_ready_state()
 if status==WebSocketPeer.STATE_CLOSED:
  if not lab_frame_ms.is_empty():
   lab_frame_ms.sort()
   print("LAB FRAME INTERVAL MS n=",lab_frame_ms.size()," p50=",lab_frame_ms[int(lab_frame_ms.size()*0.5)]," p95=",lab_frame_ms[mini(lab_frame_ms.size()-1,int(lab_frame_ms.size()*0.95))])
  pose_seen.clear()
  tracking_goals.clear()
  tracking=false
  get_tree().quit(0 if lab_actions>0 and lab_poses>0 else 5)
  return
 if Time.get_ticks_msec()-lab_started>90000:
  push_error("Lab timeout")
  get_tree().quit(5)
  return
 if status!=WebSocketPeer.STATE_OPEN: return
 var t=Time.get_ticks_usec()
 if lab_frame_tick>0 and lab_frame_ms.size()<10000:
  lab_frame_ms.append((t-lab_frame_tick)/1000.0)
 lab_frame_tick=t
 # Process bounded messages; latest pose overrides prior pose; no frame backlog.
 for i in mini(lab_socket.get_available_packet_count(),16):
  var packet=lab_socket.get_packet()
  if packet.size()>512: continue
  receive_packet(packet.get_string_from_utf8())
func receive_action_packet(raw: String) -> bool:
 if online_mode: return false
 if raw.length()>512: return false
 var p=JSON.parse_string(raw)
 if not p is Dictionary or p.get("v")!=1: return false
 var seq=p.get("seq")
 var age=p.get("age_ms")
 if not (seq is float or seq is int) or not is_finite(float(seq)) or seq!=floor(seq) or seq<=last_action_packet or seq>9007199254740991: return false
 if not (age is float or age is int) or not is_finite(float(age)) or age<0 or age>350: return false
 var name=p.get("action")
 if not name in ["LEFT_PUNCH","PUNCH","KICK","BLOCK","CHI"]: return false
 last_action_packet=int(seq)
 if name=="CHI" and not can_chi(): return false
 if duel_owner!=null and (duel_owner.fight.winner!=-1 or hit_timer>0): return false
 if mode=="GUARD":
  start_packet_action(name,int(seq))
  return true
 # One slot only, near recovery; never turn delayed observations into attacks.
 var remaining=(duration-elapsed)*1000.0
 if remaining>ACTION_BUFFER_MS or remaining+float(age)>ACTION_MAX_AGE_MS or not queued_action.is_empty(): return false
 if not tracked_for_action(name): return false
 queued_action={"name":name,"seq":int(seq),"expires":Time.get_ticks_msec()+mini(ACTION_BUFFER_MS,int(ACTION_MAX_AGE_MS-float(age)))}
 return true
func start_packet_action(name: String,seq: int):
 var prev=mode
 action(name)
 if mode!=prev:
  pending_action_ack=seq
  lab_actions+=1
  lab_last_activity=Time.get_ticks_msec()
  if mode=="KICK": lab_kick_reported=false
func tracked_for_action(name: String) -> bool:
 var l=pose_seen.has("left_arm")
 var r=pose_seen.has("right_arm")
 if name=="LEFT_PUNCH": return l
 if name=="PUNCH": return r
 if name=="CHI": return l and r
 return l or r
func try_queued_action():
 if queued_action.is_empty(): return
 var next=queued_action
 queued_action={}
 if tracked_for_action(next.name) and Time.get_ticks_msec()<=int(next.expires):
  start_packet_action(next.name,next.seq)
func bone(n: String,parent: int,offset: Vector3) -> int:
 var idx=sk.get_bone_count()
 sk.add_bone(n)
 sk.set_bone_parent(idx,parent)
 sk.set_bone_rest(idx,Transform3D(Basis.IDENTITY,offset))
 return idx
func attach_shape(b: int,p: Vector3,size: Vector3,color: Color) -> BoneAttachment3D:
 var a=BoneAttachment3D.new()
 a.name="Attachment_"+str(b)+"_"+str(sk.get_child_count())
 sk.add_child(a)
 a.bone_idx=b
 var m=MeshInstance3D.new()
 var mesh=SphereMesh.new()
 mesh.radius=0.5
 mesh.height=1.0
 m.mesh=mesh
 m.position=p
 m.scale=size
 var mat=StandardMaterial3D.new()
 mat.albedo_color=color
 mat.roughness=0.68
 m.material_override=mat
 a.add_child(m)
 return a
# VRM 0.x glTF skin import. No material/spring extension interpretation.
# Uses explicit VRM humanoid semantic mapping, not guessed joint names.
func find_skeleton(n: Node) -> Skeleton3D:
 if n is Skeleton3D: return n
 for child in n.get_children():
  var found=find_skeleton(child)
  if found!=null: return found
 return null
func load_vrm(path: String) -> bool:
 var f=FileAccess.open(path,FileAccess.READ)
 if f==null or f.get_length()<20: return false
 if f.get_32()!=0x46546c67 or f.get_32()!=2: return false
 var declared=f.get_32()
 var size=f.get_32()
 if declared!=f.get_length() or size>declared-20 or f.get_32()!=0x4e4f534a: return false
 var json=JSON.parse_string(f.get_buffer(size).get_string_from_utf8())
 if not json is Dictionary: return false
 var human=json.get("extensions",{}).get("VRM",{}).get("humanoid",{}).get("humanBones",[])
 var bone_map={}
 for h in human:
  var i=int(h.get("node",-1))
  if i>=0 and i<json.nodes.size(): bone_map[h.bone]=json.nodes[i].get("name","")
 # Check actual model from original VRM bytes, never mutate or distribute the asset.
 var doc=GLTFDocument.new()
 var state=GLTFState.new()
 if doc.append_from_file(path,state)!=OK: return false
 var scene=doc.generate_scene(state)
 if scene==null: return false
 visual_root.add_child(scene)
 sk=find_skeleton(scene)
 if sk==null: return false
 if not sk.global_transform.is_equal_approx(Transform3D.IDENTITY):
  push_warning("Prototype only supports identity global skeleton transform")
  return false
 vrm_mode=true
 for name in ["chest","upperChest","spine"]:
  chest_index=sk.find_bone(bone_map.get(name,""))
  if chest_index>=0: break
 for side in ["left","right"]:
  var sign_x=-1.0 if side=="left" else 1.0
  for limb_type in ["arm","leg"]:
   var names=["UpperArm","LowerArm","Hand"] if limb_type=="arm" else ["UpperLeg","LowerLeg","Foot"]
   var ids=[]
   for part in names:
    var semantic=side+part
    if not bone_map.has(semantic): return false
    var idx=sk.find_bone(bone_map[semantic])
    if idx<0: return false
    ids.append(idx)
   if sk.get_bone_parent(ids[1])!=ids[0] or sk.get_bone_parent(ids[2])!=ids[1]: return false
   var a=sk.get_bone_global_rest(ids[0]).origin
   var b=sk.get_bone_global_rest(ids[1]).origin
   var c=sk.get_bone_global_rest(ids[2]).origin
   var l1=a.distance_to(b)
   var l2=b.distance_to(c)
   if l1<0.02 or l2<0.02: return false
   var k=side+"_"+limb_type
   lab_anchors[k]=Vector3(sign_x*0.31,1.48,0) if limb_type=="arm" else Vector3(sign_x*0.16,0.94,0)
   model_anchors[k]=a
   model_scales[k]=(l1+l2)/(0.64 if limb_type=="arm" else 0.82)
   setup_ik(k,ids[0],ids[1],ids[2],l1,l2,Vector3(sign_x*0.9,1.12,0.12) if limb_type=="arm" else Vector3(sign_x*0.16,0.5,-0.65))
 # Each finger joint is mapped from semantic VRM metadata. Local bend
 # axes derive from rest direction; this model's palms face downward in T-pose.
 for side in ["left","right"]:
  for digit in ["Thumb","Index","Middle","Ring","Little"]:
   var ids=[]
   for part in ["Proximal","Intermediate","Distal"]:
    var name=bone_map.get(side+digit+part,"")
    var idx=sk.find_bone(name)
    if idx<0: return false
    ids.append(idx)
   for i in range(3):
    var idx: int=ids[i]
    var rest=sk.get_bone_global_rest(idx)
    var direction: Vector3
    if i<2: direction=sk.get_bone_global_rest(ids[i+1]).origin-rest.origin
    else: direction=rest.origin-sk.get_bone_global_rest(ids[i-1]).origin
    var axis_world=direction.normalized().cross(Vector3.DOWN)
    if axis_world.length()<0.1: return false
    var axis_local=(rest.basis.inverse()*axis_world).normalized()
    var angle=deg_to_rad([35.0,50.0,35.0][i] if digit!="Thumb" else [18.0,25.0,18.0][i])
    finger_joints.append({"side":side,"digit":["Thumb","Index","Middle","Ring","Little"].find(digit),"idx":idx,"axis":axis_local,"angle":angle,"rest":sk.get_bone_rest(idx).basis.get_rotation_quaternion()})
   var attachment=BoneAttachment3D.new()
   attachment.name=side+digit+"_tip"
   sk.add_child(attachment)
   attachment.bone_idx=ids[2]
   var orb=MeshInstance3D.new()
   var sphere=SphereMesh.new()
   sphere.radius=0.015
   sphere.height=0.03
   orb.mesh=sphere
   var mat=StandardMaterial3D.new()
   mat.albedo_color=Color("#5ce9ff")
   mat.emission_enabled=true
   mat.emission=Color("#51d5ff")
   mat.emission_energy_multiplier=2.0
   orb.material_override=mat
   var distal=sk.get_bone_global_rest(ids[2])
   var preceding=sk.get_bone_global_rest(ids[1])
   orb.position=distal.basis.inverse()*(distal.origin-preceding.origin)*0.65
   attachment.add_child(orb)
   orb.visible=false
   tips[side+digit]=orb
   finger_fixture[side+digit]=ids
 var orientation=preload("res://end_orientation.gd").new()
 orientation.name="EndOrientation"
 for side in ["left","right"]:
  var arm: Array=chains[side+"_arm"]
  var leg: Array=chains[side+"_leg"]
  # Rotate each model's T-pose palm axis from +/-X to forward -Z.
  var hand_basis=sk.get_bone_global_rest(arm[2]).basis
  var side_yaw=PI/2 if side=="right" else -PI/2
  orientation.rotations[arm[2]]=Basis(Vector3.UP,side_yaw)*hand_basis
  orientation.rotations[leg[2]]=sk.get_bone_global_rest(leg[2]).basis
 sk.add_child(orientation)
 print("VRM mapped: ",sk.get_bone_count()," bones; ",chains.size()," chains")
 print("VRM fingers: ",finger_joints.size()," mapped joints; ",tips.size()," fingertip effects")
 return true
func mapped_goal(k: String,p: Vector3) -> Vector3:
 if not vrm_mode: return p
 return model_anchors[k]+(p-lab_anchors[k])*model_scales[k]
func limb(k: String,parent: int,offset: Vector3,l1: float,l2: float,w: float,color: Color):
 var a=bone(k+"_upper",parent,offset)
 var b=bone(k+"_lower",a,Vector3(0,-l1,0))
 var c=bone(k+"_end",b,Vector3(0,-l2,0))
 attach_shape(a,Vector3(0,-l1*0.5,0),Vector3(w,l1+0.06,w),color)
 attach_shape(b,Vector3(0,-l2*0.5,0),Vector3(w*0.86,l2+0.05,w*0.86),color)
 var end=attach_shape(c,Vector3(0,-0.035,0),Vector3(w*1.16,0.15,w*1.1),Color("#bb987f") if k.ends_with("arm") else Color("#233647"))
 if k.ends_with("arm"):
  var orb=MeshInstance3D.new()
  var sphere=SphereMesh.new()
  sphere.radius=0.058
  sphere.height=0.116
  orb.mesh=sphere
  var mat=StandardMaterial3D.new()
  mat.albedo_color=Color("#5ce9ff")
  mat.emission_enabled=true
  mat.emission=Color("#51d5ff")
  mat.emission_energy_multiplier=2.0
  orb.material_override=mat
  orb.position=Vector3(0,-0.11,0)
  end.add_child(orb)
  orb.visible=false
  tips[k]=orb
 setup_ik(k,a,b,c,l1,l2,Vector3(-0.9 if k.begins_with("left") else 0.9,1.12,0.12) if k.ends_with("arm") else Vector3(offset.x,0.5,-0.65))
func setup_ik(k: String,a: int,b: int,c: int,l1: float,l2: float,pole: Vector3):
 var t=Node3D.new()
 t.name=k+"_target"
 visual_root.add_child(t)
 targets[k]=t
 var p=Node3D.new()
 p.name=k+"_pole"
 visual_root.add_child(p)
 p.position=mapped_goal(k,pole)
 poles[k]=p
 var ik=TwoBoneIK3D.new()
 ik.name=k+"_IK"
 sk.add_child(ik)
 ik.set_setting_count(1)
 ik.set_root_bone_name(0,sk.get_bone_name(a))
 ik.set_middle_bone_name(0,sk.get_bone_name(b))
 ik.set_end_bone_name(0,sk.get_bone_name(c))
 ik.set_target_node(0,ik.get_path_to(t))
 ik.set_pole_node(0,ik.get_path_to(p))
 chains[k]=[a,b,c,l1,l2]
func stage():
 var ground=MeshInstance3D.new()
 var box=BoxMesh.new()
 box.size=Vector3(12,0.10,12)
 ground.mesh=box
 ground.position.y=-0.05
 var mat=StandardMaterial3D.new()
 mat.albedo_color=Color("#26323e")
 mat.roughness=0.92
 ground.material_override=mat
 add_child(ground)
 arena_fallback=ground
 var sun=DirectionalLight3D.new()
 sun.rotation_degrees=Vector3(-48,-28,0)
 sun.light_energy=1.3
 sun.shadow_enabled=not lab_low
 add_child(sun)
 arena_sun=sun
 var fill=OmniLight3D.new()
 fill.position=Vector3(-2,2,-2)
 fill.light_color=Color("#69c6ec")
 fill.light_energy=1.4
 add_child(fill)
 render_fill=fill
 fill.visible=not lab_low
 if lab_low: get_viewport().scaling_3d_scale=0.65
 camera=Camera3D.new()
 add_child(camera)
 camera.fov=40.0
 camera.near=0.03
 third_person()
 camera.current=true
 var ui=CanvasLayer.new()
 add_child(ui)
 label=Label.new()
 label.position=Vector2(20,15)
 label.add_theme_font_size_override("font_size",21)
 ui.add_child(label)
# Web graphics can shed optional GPU work without touching either combat
# authority or camera recognition. A manual mode overrides Auto completely.
func _on_web_quality(args:Array):
 if args.size()==1 and args[0] is String and render_budget.set_mode(args[0]):
  apply_render_level(render_budget.level)

func _on_web_pressure(args:Array):
 if args.size()==1 and finite_number(args[0]):
  camera_pressure=clampf(float(args[0]),0,1000)
  camera_pressure_at=Time.get_ticks_msec()

func apply_render_level(level:int):
 render_level=clampi(level,0,2)
 get_viewport().scaling_3d_scale=[1.0,0.85,0.65][render_level]
 arena_sun.shadow_enabled=render_level<2
 render_fill.visible=render_level<2
 frame_ignore_until=Time.get_ticks_msec()+1800
 frame_window.clear()
 frame_window_start=0
 if OS.has_feature("web"):
  var window=JavaScriptBridge.get_interface("window")
  window.palmstrikeRigQualityName=render_budget.mode
  window.palmstrikeRigQualityLevel=render_budget.LEVELS[render_level]
 lab_send({"kind":"render_quality","mode":render_budget.mode,"level":render_budget.LEVELS[render_level],"scale":get_viewport().scaling_3d_scale,"shadows":arena_sun.shadow_enabled})

func track_render_budget():
 var now=Time.get_ticks_usec()
 var interval=(now-frame_last_us)/1000.0
 frame_last_us=now
 var ms=Time.get_ticks_msec()
 if ms<frame_ignore_until or arena_loading!="" or arena_current=="" or interval<=0 or interval>1000:
  frame_window.clear()
  frame_window_start=0
  return
 if frame_window_start==0:frame_window_start=ms
 if frame_window.size()<300:frame_window.append(interval)
 if ms-frame_window_start<2000:return
 if frame_window.size()>=4:
  frame_window.sort()
  var p50=frame_window[int(frame_window.size()*0.5)]
  var p90=frame_window[mini(frame_window.size()-1,int(frame_window.size()*0.9))]
  var pressure=camera_pressure if ms-camera_pressure_at<1500 else 0.0
  lab_send({"kind":"render_budget","level":render_budget.LEVELS[render_level],"p50":p50,"p90":p90,"n":frame_window.size(),"camera_pressure":pressure,"draws":RenderingServer.get_rendering_info(RenderingServer.RENDERING_INFO_TOTAL_DRAW_CALLS_IN_FRAME),"primitives":RenderingServer.get_rendering_info(RenderingServer.RENDERING_INFO_TOTAL_PRIMITIVES_IN_FRAME)})
  if render_budget.observe(p50,p90,pressure):apply_render_level(render_budget.level)
 frame_window.clear()
 frame_window_start=ms

func can_chi()->bool:
 if duel_owner!=null: return duel_owner.fight.can_cast(duel_id)
 return charge>=100
func action(a: String):
 if duel_owner!=null and duel_owner.online_mode:
  if duel_id==0 and OS.has_feature("web"):
   var window=JavaScriptBridge.get_interface("window")
   if window.palmstrikeRigIntent!=null: window.palmstrikeRigIntent(a)
  return
 if mode != "GUARD" or hit_timer>0: return
 if a=="CHI" and not can_chi(): return
 if not a in ["LEFT_PUNCH","PUNCH","KICK","CHI","BLOCK"]: return
 if duel_owner!=null:
  if not duel_owner.fight.begin(duel_id,a): return
  charge=duel_owner.fight.meter[duel_id]
 previous_endpoint=null
 mode=a
 elapsed=0
 duration=0.57 if a in ["PUNCH","LEFT_PUNCH"] else 0.8
 if a=="CHI" and duel_owner==null: charge=0
func third_person():
 camera.position=Vector3(2.7,1.35,-duel_spacing*0.5) if duel_mode else Vector3(1.8,1.22,-2.7)
 camera.fov=40
 camera.look_at(Vector3(0,0.83,-duel_spacing*0.5 if duel_mode else 0.0))
func first_person():
 camera.fov=78
 if vrm_mode:
  var head=sk.find_bone("J_Bip_C_Head")
  var pos=sk.get_bone_global_rest(head).origin if head>=0 else Vector3(0,1.38,0)
  camera.position=pos+Vector3(0,0.08,-0.13)
 else: camera.position=Vector3(0,1.65,-0.15)
 camera.look_at(camera.position+Vector3(0,-0.5,-1))
func _input(e):
 if duel_id==1: return
 if e is InputEventKey and e.pressed and not e.echo:
  match e.keycode:
   KEY_J: action("PUNCH")
   KEY_K: action("KICK")
   KEY_L: action("CHI")
   KEY_B: action("BLOCK")
   KEY_C:
    if duel_owner==null: charge=100 # explicit lab-only charge control
   KEY_R:
    if duel_mode and fight.winner!=-1: reset_duel()
   KEY_V:
    if camera.fov<60: first_person()
    else: third_person()
# A provider adapter may feed timestamped, calibrated model-space wrist positions.
# This never infers depth from MediaPipe z alone or forwards camera frames.
func apply_wrist_targets(packet_id: int,left: Vector3,right: Vector3) -> bool:
 if packet_id<=last_packet or not left.is_finite() or not right.is_finite(): return false
 last_packet=packet_id
 tracked_at=Time.get_ticks_msec()
 tracking=true
 for pair in [["left_arm",left],["right_arm",right]]:
  var p: Vector3=pair[1]
  tracking_goals[pair[0]]=Vector3(clampf(p.x,-0.8,0.8),clampf(p.y,0.9,1.9),clampf(p.z,-0.72,0.25))
  pose_seen[pair[0]]=tracked_at
 return true
func _process(delta):
 frame_count+=1
 if duel_id==0 and OS.has_feature("web"): track_render_budget()
 poll_lab()
 var was_tracking=tracking
 for k in pose_seen.keys():
  if Time.get_ticks_msec()-int(pose_seen[k])>CAMERA_TIMEOUT_MS:
   pose_seen.erase(k)
   tracking_goals.erase(k)
   finger_curls.erase(k.trim_suffix("_arm"))
 if tracking and Time.get_ticks_msec()-tracked_at>CAMERA_TIMEOUT_MS:
  pose_seen.clear()
  tracking_goals.clear()
  finger_curls.clear()
 tracking=not tracking_goals.is_empty()
 if not tracking: queued_action.clear()
 if duel_mode and not duel_test and not online_mode and rival!=null: update_locomotion(delta)
 if duel_owner!=null and duel_owner.online_mode and duel_owner.online_phase=="fighting" and visual_root.visible:
  var old_pos=visual_root.global_position
  var blend=1.0-exp(-22.0*delta)
  visual_root.global_position=old_pos.lerp(online_target,blend)
  visual_root.rotation.y=lerp_angle(visual_root.rotation.y,online_yaw,blend)
  walk_velocity=(visual_root.global_position-old_pos)/maxf(delta,0.001)
  if mode!="GUARD": elapsed=lerpf(elapsed,online_target_progress,blend)
 if was_tracking and not tracking and not lab_stale_reported:
  motion_axis=Vector2.ZERO
  motion_expire=-1
  lab_stale_reported=true
  lab_send({"kind":"lost"})
 for k in REST: goal[k]=tracking_goals.get(k,REST[k])
 if hit_timer>0:
  hit_timer=maxf(0,hit_timer-delta)
 if chest_index>=0 and duel_owner!=null:
  var recoil=sin(PI*clampf(hit_timer/0.22,0,1))*hit_strength
  sk.set_bone_pose_rotation(chest_index,chest_rest*Quaternion(Vector3.RIGHT,-recoil))
 if duel_owner!=null and mode=="GUARD" and walk_velocity.length()>0.04:
  gait_phase+=delta*9.5
  var local_dir:Vector3=visual_root.global_basis.inverse()*walk_velocity.normalized()
  for side in ["left","right"]:
   var phase=sin(gait_phase+(PI if side=="right" else 0.0))
   var stride=local_dir*0.115*phase
   stride.y=maxf(0,phase)*0.075
   goal[side+"_leg"]=REST[side+"_leg"]+stride

 if mode!="GUARD":
  if duel_owner==null or not duel_owner.online_mode: elapsed+=delta
  var n=clampf(elapsed/duration,0,1)
  var envelope=sin(PI*n)
  match mode:
   "LEFT_PUNCH": goal["left_arm"]=REST["left_arm"].lerp(Vector3(-0.24,1.44,-0.62),envelope)
   "PUNCH": goal["right_arm"]=REST["right_arm"].lerp(Vector3(0.24,1.44,-0.62),envelope)
   "KICK": goal["right_leg"]=REST["right_leg"].lerp(Vector3(0.18,0.74,-0.78),envelope)
   "BLOCK":
    goal["left_arm"]=REST["left_arm"].lerp(Vector3(-0.15,1.70,-0.37),envelope)
    goal["right_arm"]=REST["right_arm"].lerp(Vector3(0.15,1.70,-0.37),envelope)
   "CHI":
    goal["left_arm"]=REST["left_arm"].lerp(Vector3(-0.39,1.64,-0.49),envelope)
    goal["right_arm"]=REST["right_arm"].lerp(Vector3(0.39,1.64,-0.49),envelope)
  if n>=1.0 and (duel_owner==null or not duel_owner.online_mode):
   mode="GUARD"
   try_queued_action()
 for k in targets:
  targets[k].position=targets[k].position.lerp(mapped_goal(k,goal[k]),1-exp(-20*delta))
 if vrm_mode:
  # Per-finger targets are independent and return to relaxed guard when lost.
  for side in ["left","right"]:
   var observed=finger_curls.get(side)
   for digit in range(5):
    var desired=0.55 if observed==null else float(observed[digit])
    if mode=="BLOCK" or (mode=="LEFT_PUNCH" and side=="left") or (mode=="PUNCH" and side=="right"): desired=0.88
    elif mode=="CHI": desired=0.15
    var key=side+str(digit)
    finger_blends[key]=lerpf(finger_blends.get(key,0.0),desired,1-exp(-28*delta))
  for joint in finger_joints:
   var amount: float=finger_blends[joint.side+str(joint.digit)]
   if absf(amount-float(finger_applied.get(joint.idx,-1.0)))>=0.002:
    sk.set_bone_pose_rotation(joint.idx,joint.rest*Quaternion(joint.axis,joint.angle*amount))
    finger_applied[joint.idx]=amount
 if duel_owner!=null: charge=duel_owner.fight.meter[duel_id]
 for k in tips: tips[k].visible=can_chi() or mode=="CHI"
 if duel_id==1: return
 if arena_test:
  run_arena_test()
  return
 if duel_mode:
  update_duel(delta)
  return
 label.text="PALMSTRIKE / RIG LAB   "+mode+"    CHI "+str(charge)+"%\nJ punch   K kick   B block   C fill Chi   L cast   V camera"
 if test_mode: test_step()
 if not proof_dir.is_empty(): proof_step()
func proof_capture(name: String):
 proof_busy=true
 await RenderingServer.frame_post_draw
 var im=get_viewport().get_texture().get_image()
 if im==null or im.is_empty():
  push_error("render capture was empty")
  get_tree().quit(3)
  return
 if im.save_png(proof_dir.path_join(name+".png"))!=OK:
  push_error("render capture failed")
  get_tree().quit(3)
  return
 print("Captured ",name," ",im.get_width(),"x",im.get_height())
 proof_busy=false
func proof_step():
 var now=Time.get_ticks_usec()
 if proof_last_frame>0 and frame_count>10: proof_frame_times.append((now-proof_last_frame)/1000.0)
 proof_last_frame=now
 if proof_busy: return
 if not fixture_packet.is_empty():
  if proof_stage==0 and frame_count>=9:
   proof_stage=1;proof_capture("fixture-guard")
  elif proof_stage==1:
   if not receive_action_packet(FileAccess.get_file_as_string(fixture_packet)) or mode!="KICK":
    push_error("Captured input packet did not enter kick")
    get_tree().quit(4)
    return
   proof_stage=2
  elif proof_stage==2 and elapsed>=duration*0.48:
   if measurements["right_leg"][2].y<=mapped_goal("right_leg",Vector3(0,0.35,0)).y:
    push_error("Captured input kick did not lift foot")
    get_tree().quit(4)
    return
   proof_stage=3;proof_capture("fixture-kick")
  elif proof_stage==3:
   print("CAPTURED WEBCAM PROVIDER PACKET REPLAY: actual VRM kick PASS")
   get_tree().quit()
  return
 if proof_stage==0 and frame_count>=9:
  proof_stage=1; proof_capture("guard")
 elif proof_stage==1:
  action("PUNCH");proof_stage=2
 elif proof_stage==2 and elapsed>=duration*0.48:
  proof_stage=3;proof_capture("punch")
 elif proof_stage==3 and mode=="GUARD":
  action("KICK");proof_stage=4
 elif proof_stage==4 and elapsed>=duration*0.48:
  proof_stage=5;proof_capture("kick")
 elif proof_stage==5 and mode=="GUARD":
  charge=100;proof_stage=6
 elif proof_stage==6:
  proof_stage=7;proof_capture("charged")
 elif proof_stage==7:
  action("CHI");proof_stage=8
 elif proof_stage==8 and elapsed>=duration*0.48:
  proof_stage=9;proof_capture("cast")
 elif proof_stage==9 and mode=="GUARD":
  first_person();proof_stage=10
 elif proof_stage==10:
  proof_stage=11;proof_capture("fpv")
 elif proof_stage==11:
  proof_frame_times.sort()
  print("Software render frame intervals ms n=",proof_frame_times.size()," p50=",proof_frame_times[int(proof_frame_times.size()*0.5)]," p95=",proof_frame_times[mini(proof_frame_times.size()-1,int(proof_frame_times.size()*0.95))])
  get_tree().quit()

func _measure():
 for k in chains:
  var c: Array=chains[k]
  var a=sk.get_bone_global_pose(c[0]).origin
  var b=sk.get_bone_global_pose(c[1]).origin
  var end=sk.get_bone_global_pose(c[2]).origin
  measurements[k]=[a,b,end]
 if duel_owner!=null: duel_owner.resolve_contact(self)
 # Report post-IK result, not just reception of a message.
 if lab_socket!=null or (OS.has_feature("web") and duel_id==0):
  if pending_pose_ack>=0 and measurements.has("left_arm") and measurements.has("right_arm"):
   var l: Vector3=measurements["left_arm"][2]
   var r: Vector3=measurements["right_arm"][2]
   var lc=[]
   var rc=[]
   if vrm_mode:
    for side in ["left","right"]:
     var measured=[]
     for digit in range(5):
      for joint in finger_joints:
       if joint.side==side and joint.digit==digit:
        measured.append(snappedf(joint.rest.angle_to(sk.get_bone_pose_rotation(joint.idx))/joint.angle,0.01))
        break
     if side=="left": lc=measured
     else: rc=measured
   var ack={"kind":"pose_ack","seq":pending_pose_ack,"tracking":tracking,"left":[l.x,l.y,l.z],"right":[r.x,r.y,r.z],"left_curls":lc,"right_curls":rc}
   if duel_mode:
    var pos=visual_root.global_position
    ack["position"]=[snappedf(pos.x,0.001),snappedf(pos.z,0.001)]
    ack["motion_seq"]=motion_seq
    ack["speed"]=snappedf(walk_velocity.length(),0.001)
   lab_send(ack)
   pending_pose_ack=-1
  if pending_action_ack>=0:
   lab_send({"kind":"action_ack","seq":pending_action_ack,"mode":mode})
   pending_action_ack=-1
  if mode=="KICK" and not lab_kick_reported and measurements.has("right_leg") and measurements["right_leg"][2].y>mapped_goal("right_leg",Vector3(0,0.35,0)).y:
   lab_kick_reported=true
   lab_send({"kind":"kick_lift","y":measurements["right_leg"][2].y})
func check(condition: bool,msg: String):
 if not condition: failures.append(msg)
func test_step():
 if frame_count<12: return
 if test_phase==0:
  check(measurements.size()==4,"four chains evaluated")
  for k in chains:
   if not measurements.has(k): continue
   var m: Array=measurements[k]
   check(m[2].distance_to(targets[k].position)<0.035,k+" reachable target error")
   print(k," target error: ",m[2].distance_to(targets[k].position))
   check(m[2].is_finite() and absf(m[0].distance_to(m[1])-chains[k][3])<0.002 and absf(m[1].distance_to(m[2])-chains[k][4])<0.002,k+" limb lengths")
  check(mode=="GUARD","initial guard")
  if vrm_mode:
   check(finger_joints.size()==30 and tips.size()==10,"30 finger joints and ten tips")
   for joint in finger_joints:
    var pose=sk.get_bone_pose_rotation(joint.idx)
    check(pose.is_finite() and joint.rest.angle_to(pose)>0.02,"finger curled "+str(joint.idx))
   for k in tips: check(not tips[k].visible,"uncharged tip hidden "+k)
  action("CHI")
  check(mode=="GUARD","empty chi rejected")
  check(not receive_action_packet('{"v":1,"seq":1,"action":"PUNCH","age_ms":351}'),"old action rejected")
  check(receive_action_packet('{"v":1,"seq":2,"action":"PUNCH","age_ms":12}'),"fresh action accepted")
  check(not receive_action_packet('{"v":1,"seq":2,"action":"PUNCH","age_ms":12}'),"duplicate action rejected")
  test_phase=1; test_start=frame_count
 elif test_phase==1 and frame_count-test_start>=15:
  check(measurements["right_arm"][2].z < mapped_goal("right_arm",Vector3(0,0,-0.40)).z,"punch wrist moves forward")
  test_phase=2
 elif test_phase==2 and mode=="GUARD":
  action("KICK");test_phase=3;test_start=frame_count
 elif test_phase==3 and frame_count-test_start>=23:
  check(measurements["right_leg"][2].y>mapped_goal("right_leg",Vector3(0,0.35,0)).y,"kick foot lifts")
  test_phase=4
 elif test_phase==4 and mode=="GUARD":
  charge=100;action("CHI")
  check(mode=="CHI" and charge==0,"cast spends charged chi")
  test_phase=5
 elif test_phase==5 and mode=="CHI":
  if elapsed>0.1:
   for k in tips: check(tips[k].visible,"casting tip visible "+k)
 elif test_phase==5 and mode=="GUARD":
  if vrm_mode:
   for k in tips: check(not tips[k].visible,"spent tip hidden "+k)
  check(apply_wrist_targets(1,Vector3(-0.3,1.6,-0.4),Vector3(0.3,1.6,-0.4)),"valid wrist packet")
  check(not apply_wrist_targets(1,Vector3.ZERO,Vector3.ZERO),"duplicate rejected")
  check(not apply_wrist_targets(2,Vector3(NAN,0,0),Vector3.ZERO),"invalid rejected")
  tracked_at-=500
  test_phase=6
 elif test_phase==6:
  check(not tracking,"stale tracking returns to guard")
  check(receive_action_packet('{"v":1,"seq":3,"action":"LEFT_PUNCH","age_ms":1}'),"left punch accepted")
  test_phase=7; test_start=frame_count
 elif test_phase==7 and frame_count-test_start>=15:
  check(measurements["left_arm"][2].z<mapped_goal("left_arm",Vector3(0,0,-0.40)).z,"left wrist moves forward")
  test_phase=8
 elif test_phase==8 and mode=="GUARD":
  check(receive_pose_packet({"v":1,"seq":4,"age_ms":0,"left":[0.28,0.5],"right":[0.72,0.5],"left_curls":[0.1,0.1,0.1,0.9,0.9],"right_curls":[0.9,0.9,0.9,0.9,0.9]}),"independent curl packet")
  check(not receive_pose_packet({"v":1,"seq":5,"age_ms":0,"left":null,"right":null,"left_curls":[0,0,0,0,0]}),"orphan fingers rejected")
  test_phase=9;test_start=frame_count
 elif test_phase==9 and frame_count-test_start>=14:
  if vrm_mode:
   var left_index=0.0
   var left_ring=0.0
   var right_index=0.0
   for joint in finger_joints:
    var amount=joint.rest.angle_to(sk.get_bone_pose_rotation(joint.idx))/joint.angle
    if joint.side=="left" and joint.digit==1: left_index=maxf(left_index,amount)
    if joint.side=="left" and joint.digit==3: left_ring=maxf(left_ring,amount)
    if joint.side=="right" and joint.digit==1: right_index=maxf(right_index,amount)
   check(left_index<0.25 and left_ring>0.7 and right_index>0.7,"actual independent finger rotations")
  action("PUNCH")
  check(not receive_action_packet('{"v":1,"seq":4,"action":"LEFT_PUNCH","age_ms":0}'),"early attack not queued")
  elapsed=duration-0.08
  check(not receive_action_packet('{"v":1,"seq":5,"action":"LEFT_PUNCH","age_ms":300}'),"queue would be stale")
  check(receive_action_packet('{"v":1,"seq":6,"action":"LEFT_PUNCH","age_ms":5}'),"one fresh recovery action queued")
  check(not receive_action_packet('{"v":1,"seq":7,"action":"KICK","age_ms":5}'),"second queued attack rejected")
  test_phase=10
 elif test_phase==10 and mode=="LEFT_PUNCH":
  check(queued_action.is_empty(),"queued attack started")
  elapsed=duration-0.05
  check(receive_action_packet('{"v":1,"seq":8,"action":"PUNCH","age_ms":5}'),"second chain accepted")
  check(receive_pose_packet({"v":1,"seq":9,"age_ms":0,"left":null,"right":null}),"tracking loss packet")
  check(queued_action.is_empty(),"lost tracking cancels queued attack")
  test_phase=11
 elif test_phase==11 and mode=="GUARD":
  check(receive_pose_packet({"v":1,"seq":10,"age_ms":0,"left":[0.28,0.5],"right":[0.72,0.5]}),"tracking reacquired")
  action("PUNCH")
  elapsed=duration-0.04
  check(receive_action_packet('{"v":1,"seq":9,"action":"LEFT_PUNCH","age_ms":5}'),"expiry test buffered")
  queued_action.expires=Time.get_ticks_msec()-1
  test_phase=12
 elif test_phase==12 and mode=="GUARD":
  check(queued_action.is_empty(),"expired attack discarded")
  print("RIG LAB: ", "PASS" if failures.is_empty() else failures)
  get_tree().quit(0 if failures.is_empty() else 1)

# Game-space contact: a simplified match collider built from the defender rig.
# The same checked rules are used for both local fighters.
func body_segment(actor:Node3D)->Array:
 var j=actor.chains
 var hips=(actor.sk.get_bone_global_rest(j.left_leg[0]).origin+actor.sk.get_bone_global_rest(j.right_leg[0]).origin)*0.5
 var shoulders=(actor.sk.get_bone_global_rest(j.left_arm[0]).origin+actor.sk.get_bone_global_rest(j.right_arm[0]).origin)*0.5
 var radius=actor.sk.get_bone_global_rest(j.left_arm[0]).origin.distance_to(actor.sk.get_bone_global_rest(j.right_arm[0]).origin)*0.6
 var lower_reach:float=(j.right_leg[3]+j.right_leg[4])*0.55
 return [actor.sk.to_global(hips-Vector3(0,lower_reach,0)),actor.sk.to_global(shoulders),maxf(0.14,radius)]
func point_to_segment(p:Vector3,a:Vector3,b:Vector3)->float:
 var ab=b-a
 return p.distance_to(a+ab*clampf((p-a).dot(ab)/maxf(ab.length_squared(),0.00001),0,1))
func resolve_contact(actor:Node3D):
 if online_mode or fight==null or rival==null or fight.winner!=-1: return
 var id:int=actor.duel_id
 var move:String=actor.mode
 if fight.resolved[id] or move=="GUARD" or move=="BLOCK": return
 var fraction:float=actor.elapsed/maxf(actor.duration,0.001)
 if fraction<0.25 or fraction>0.78: return
 var defender=rival if id==0 else self
 if move=="CHI":
  if fraction<0.38 or actor.previous_endpoint!=null: return
  actor.previous_endpoint=Vector3.ZERO
  # A pair of visual orbs, one cast/one potential damage event.
  var start:Vector3=(actor.sk.to_global(actor.measurements.left_arm[2])+actor.sk.to_global(actor.measurements.right_arm[2]))*0.5
  var segment=body_segment(defender)
  var finish:Vector3=(segment[0]+segment[1])*0.5
  var balls=[]
  for side in [-1,1]:
   var mesh=MeshInstance3D.new()
   var orb=SphereMesh.new()
   orb.radius=0.09
   orb.height=0.18
   mesh.mesh=orb
   var color=StandardMaterial3D.new()
   color.albedo_color=Color("#67e4ff") if id==0 else Color("#ffab52")
   color.emission_enabled=true
   color.emission=color.albedo_color
   color.emission_energy_multiplier=2
   mesh.material_override=color
   add_child(mesh)
   mesh.global_position=start+Vector3(side*0.15,0,0)
   balls.append(mesh)
  projectiles.append({"id":id,"serial":fight.serial[id],"start":start,"end":finish,"elapsed":0.0,"balls":balls})
  return
 var k="right_leg" if move=="KICK" else "left_arm" if move=="LEFT_PUNCH" else "right_arm"
 if not actor.measurements.has(k): return
 var endpoint:Vector3=actor.sk.to_global(actor.measurements[k][2])
 var body=body_segment(defender)
 var radius:float=body[2]+0.07
 # Sample the latest solved end joint and its swept segment to avoid skipped contact.
 var from:Vector3=endpoint if actor.previous_endpoint==null else actor.previous_endpoint
 actor.previous_endpoint=endpoint
 for i in range(5):
  if point_to_segment(from.lerp(endpoint,float(i)/4.0),body[0],body[1])<=radius:
   record_hit(id,move,defender.mode=="BLOCK")
   return
func record_hit(id:int,move:String,blocked:bool):
 var damage:int=fight.hit(id,move,blocked)
 if damage>0:
  last_combat_text=("You" if id==0 else "Opponent")+"  "+move+"  -"+str(damage)
  if not duel_test:
   var defender=rival if id==0 else self
   if not (blocked and move in ["PUNCH","LEFT_PUNCH"]):
    defender.hit_timer=0.22
    defender.hit_strength=0.20 if move=="KICK" or move=="CHI" else 0.12
    # A launched spell may finish, but a hit interrupts still-winding attacks.
    if defender.mode!="CHI" or defender.previous_endpoint==null:
     fight.resolved[defender.duel_id]=true
     defender.mode="GUARD"
    defender.queued_action.clear()
    defender.walk_velocity=Vector3.ZERO
   else:
    defender.hit_timer=0.08
    defender.hit_strength=0.045
  print("DUEL HIT: ",id," ",move," damage=",damage," health=",fight.health," chi=",fight.meter)
  lab_send({"kind":"duel_hit","actor":id,"move":move,"damage":damage,"health":fight.health,"chi":fight.meter})
func update_duel(delta:float):
 if online_mode:
  label.text="ONLINE "+online_status+" | "+online_arena+(" (loading)" if arena_current!=online_arena else "")+" | ROUND "+str(online_round)+"\nYOU "+str(fight.health[0])+" HP  CHI "+str(fight.meter[0])+"%   |   RIVAL "+str(fight.health[1])+" HP  CHI "+str(fight.meter[1])+"% "
  if online_countdown>0: label.text+="\n"+str(online_countdown)
  update_online_effects(delta)
  follow_duel_camera(delta)
  return
 for i in range(projectiles.size()-1,-1,-1):
  var shot=projectiles[i]
  shot.elapsed+=delta
  var t:float=clampf(shot.elapsed/0.22,0,1)
  for j in range(2):
   shot.balls[j].global_position=shot.start.lerp(shot.end,t)+Vector3((j*2-1)*0.15*(1-t),0.06*sin(PI*t),0)
  if t>=1:
   var defender=rival if shot.id==0 else self
   var body=body_segment(defender)
   if fight.serial[shot.id]==shot.serial and point_to_segment(shot.end,body[0],body[1])<=float(body[2])+0.10:
    record_hit(shot.id,"CHI",false)
   for ball in shot.balls: ball.queue_free()
   projectiles.remove_at(i)
 if not duel_test and not movement_test and not mobile_test and not duel_practice and fight.winner==-1:
  opponent_wait-=delta
  if opponent_wait<=0 and rival.mode=="GUARD":
   rival.action("CHI" if rival.can_chi() else ["LEFT_PUNCH","PUNCH","KICK","BLOCK"][randi()%4])
   opponent_wait=1.4+randf()*0.6
 label.text="YOU  "+str(fight.health[0])+" HP   CHI "+str(fight.meter[0])+"%     |     RIVAL  "+str(fight.health[1])+" HP   CHI "+str(fight.meter[1])+"%\n"+last_combat_text+"     J punch  K kick  B guard  L Chi  V view   WASD move"
 if fight.winner!=-1: label.text+="\n"+("YOU WIN" if fight.winner==0 else "RIVAL WINS")+"   R rematch"
 if mobile_ui!=null:
  var ended=fight.winner!=-1
  if mobile_ui.match_over!=ended:
   mobile_ui.match_over=ended
   mobile_ui.clear()
  label.text="YOU  "+str(fight.health[0])+" HP   CHI "+str(fight.meter[0])+"%     |     RIVAL  "+str(fight.health[1])+" HP   CHI "+str(fight.meter[1])+"%\n"+last_combat_text+"  ·  Touch-only rig lab"
  if ended: label.text+="\n"+("YOU WIN" if fight.winner==0 else "RIVAL WINS")
 if duel_test: duel_test_step()
 elif movement_test: movement_test_step()
 elif mobile_test: mobile_test_step()
 if not duel_test: follow_duel_camera(delta)
func duel_test_step():
 if frame_count<15: return
 if duel_test_stage==0:
  rival.position.z=-duel_spacing*4
  check(receive_action_packet('{"v":1,"seq":1,"action":"PUNCH","age_ms":0}'),"far punch accepted")
  duel_test_stage=1
 elif duel_test_stage==1 and mode=="GUARD":
  check(fight.health[1]==100 and fight.meter[0]==0,"out of range miss")
  rival.position.z=-duel_spacing
  receive_action_packet('{"v":1,"seq":2,"action":"PUNCH","age_ms":0}')
  duel_test_stage=2
 elif duel_test_stage==2 and mode=="GUARD":
  check(fight.health[1]==90 and fight.meter[0]==14,"punch damage once and earns Chi")
  receive_action_packet('{"v":1,"seq":3,"action":"KICK","age_ms":0}')
  duel_test_stage=3
 elif duel_test_stage==3 and mode=="GUARD":
  check(fight.health[1]==73 and fight.meter[0]==32,"kick damage once")
  # Inject full meter for isolated two-cast integration test, not gameplay.
  fight.meter[0]=100
  receive_action_packet('{"v":1,"seq":4,"action":"CHI","age_ms":0}')
  duel_test_stage=4
 elif duel_test_stage==4:
  if not duel_proof.is_empty() and not duel_proof_taken and not projectiles.is_empty():
   duel_proof_taken=true
   duel_capture()
  if mode!="GUARD": return
  check(fight.health[1]==43 and fight.meter[0]==50 and fight.reserve[0],"first cast 30, second reserved")
  receive_action_packet('{"v":1,"seq":5,"action":"PUNCH","age_ms":0}')
  duel_test_stage=5
 elif duel_test_stage==5 and mode=="GUARD":
  check(fight.health[1]==33 and fight.meter[0]==50,"ordinary strike cannot refill reserve")
  receive_action_packet('{"v":1,"seq":6,"action":"CHI","age_ms":0}')
  duel_test_stage=6
 elif duel_test_stage==6 and mode=="GUARD":
  check(fight.health[1]==18 and fight.meter[0]==0 and not fight.reserve[0],"second cast 15, charge empty")
  check(not receive_action_packet('{"v":1,"seq":7,"action":"CHI","age_ms":0}'),"third cast denied")
  fight.meter[1]=100
  rival.action("CHI")
  duel_test_stage=7
 elif duel_test_stage==7 and rival.mode=="GUARD":
  check(fight.health[0]==70 and fight.meter[1]==50,"opponent same Chi rules")
  rival.action("CHI")
  duel_test_stage=8
 elif duel_test_stage==8 and rival.mode=="GUARD":
  check(fight.health[0]==55 and fight.meter[1]==0,"opponent second cast")
  rival.action("BLOCK")
  receive_action_packet('{"v":1,"seq":8,"action":"PUNCH","age_ms":0}')
  duel_test_stage=9
 elif duel_test_stage==9 and mode=="GUARD" and rival.mode=="GUARD":
  check(fight.health[1]==16 and fight.meter[0]==5,"guard chip and charge gain")
  receive_action_packet('{"v":1,"seq":9,"action":"KICK","age_ms":0}')
  duel_test_stage=10
 elif duel_test_stage==10 and mode=="GUARD":
  check(fight.health[1]==0 and fight.winner==0,"knockout floors health")
  check(not receive_action_packet('{"v":1,"seq":10,"action":"PUNCH","age_ms":0}'),"post-match action rejected")
  rival.action("PUNCH")
  check(rival.mode=="GUARD" and fight.health[0]==55,"opponent cannot attack after match")
  reset_duel()
  check(fight.health==[100,100] and fight.meter==[0,0] and fight.winner==-1,"rematch resets both fighters")
  check(not receive_action_packet('{"v":1,"seq":10,"action":"PUNCH","age_ms":0}'),"rematch does not replay old input")
  print("DUEL LAB: ","PASS" if failures.is_empty() else failures)
  get_tree().quit(0 if failures.is_empty() else 1)

func duel_capture():
 await RenderingServer.frame_post_draw
 var im=get_viewport().get_texture().get_image()
 if im!=null and not im.is_empty():
  im.save_png(duel_proof.path_join("duel-chi.png"))

func add_marker(actor:Node3D,color:Color):
 var marker=MeshInstance3D.new()
 var ring=TorusMesh.new()
 ring.inner_radius=0.23
 ring.outer_radius=0.26
 ring.rings=32
 ring.ring_segments=8
 marker.mesh=ring
 var mat=StandardMaterial3D.new()
 mat.albedo_color=color
 mat.shading_mode=BaseMaterial3D.SHADING_MODE_UNSHADED
 marker.material_override=mat
 actor.visual_root.add_child(marker)
 marker.position.y=0.025
func reset_duel():
 for shot in projectiles:
  for ball in shot.balls: ball.queue_free()
 projectiles.clear()
 fight=preload("res://duel_rules.gd").new()
 for actor in [self,rival]:
  actor.mode="GUARD"
  actor.elapsed=0.0
  actor.charge=0
  actor.previous_endpoint=null
  actor.queued_action.clear()
  actor.pose_seen.clear()
  actor.tracking_goals.clear()
  actor.finger_curls.clear()
  actor.tracking=false
  actor.pending_action_ack=-1
  actor.pending_pose_ack=-1
  actor.hit_timer=0
  actor.hit_strength=0
  actor.walk_velocity=Vector3.ZERO
  actor.visual_root.position=Vector3.ZERO
  actor.visual_root.rotation=Vector3.ZERO
  actor.motion_axis=Vector2.ZERO
  actor.motion_expire=-1
 rival.position=Vector3(0,0,-duel_spacing)
 rival.rotation.y=PI
 last_combat_text="Ready"
 opponent_wait=1.5
 if mobile_ui!=null: mobile_ui.clear()

# Movement packets use independent monotonic sequence, bounded age and axes.
func receive_motion_packet(p:Dictionary)->bool:
 if online_mode or not duel_mode or fight==null or fight.winner!=-1: return false
 var seq=p.get("seq")
 var age=p.get("age_ms")
 var x=p.get("x")
 var z=p.get("z")
 if p.get("v")!=1 or not finite_number(seq) or seq!=floor(seq) or seq<=motion_seq or seq>9007199254740991: return false
 if not finite_number(age) or age<0 or age>CAMERA_TIMEOUT_MS: return false
 if not finite_number(x) or not finite_number(z) or absf(x)>1 or absf(z)>1: return false
 motion_seq=int(seq)
 motion_axis=Vector2(x,z).limit_length(1)
 motion_expire=Time.get_ticks_msec()+int(CAMERA_TIMEOUT_MS-age)
 return true

func desired_axis()->Vector2:
 if Time.get_ticks_msec()>motion_expire: motion_axis=Vector2.ZERO
 if mobile_ui!=null and mobile_ui.stick_id!=-1: return mobile_ui.axis
 var keys=Vector2(float(Input.is_physical_key_pressed(KEY_D))-float(Input.is_physical_key_pressed(KEY_A)),float(Input.is_physical_key_pressed(KEY_W))-float(Input.is_physical_key_pressed(KEY_S)))
 return (keys.limit_length(1) if keys.length_squared()>0 else motion_axis)

func update_locomotion(delta:float):
 var dt=minf(delta,0.05)
 if fight.winner!=-1:
  walk_velocity=Vector3.ZERO
  rival.walk_velocity=Vector3.ZERO
  return
 var axis=desired_axis()
 var ai_axis=Vector2.ZERO
 if not duel_practice and not movement_test and not mobile_test:
  var separation=visual_root.global_position.distance_to(rival.visual_root.global_position)
  if separation>duel_spacing*1.08: ai_axis.y=1.0
  elif separation<duel_spacing*0.90: ai_axis.y=-0.5
 move_fighter(self,rival,axis,dt)
 move_fighter(rival,self,ai_axis,dt)
 for actor in [self,rival]:
  var other=rival if actor==self else self
  var face:Vector3=other.visual_root.global_position-actor.visual_root.global_position
  if face.length_squared()>0.001:
   var desired=atan2(-face.x,-face.z)-actor.rotation.y
   actor.visual_root.rotation.y=lerp_angle(actor.visual_root.rotation.y,desired,1-exp(-16.0*dt))

func move_fighter(actor:Node3D,other:Node3D,axis:Vector2,dt:float):
 var from:Vector3=actor.visual_root.global_position
 var toward:Vector3=other.visual_root.global_position-from
 toward.y=0
 if toward.length_squared()<0.0001: toward=Vector3(0,0,-1)
 toward=toward.normalized()
 var strafe=toward.cross(Vector3.UP)
 var intent=(strafe*axis.x+toward*axis.y).limit_length(1)
 var max_speed=1.2
 if actor.mode!="GUARD" or actor.hit_timer>0: max_speed=0.0
 var desired:Vector3=intent*max_speed
 actor.walk_velocity=actor.walk_velocity.move_toward(desired,dt*9.0)
 if max_speed==0: actor.walk_velocity=Vector3.ZERO
 var candidate:Vector3=from+actor.walk_velocity*dt
 var local_radius=3.2 if arena_current.is_empty() else float(ARENA_VISUALS[arena_current][0])*0.4-0.22
 var arena=Vector2(candidate.x,candidate.z).limit_length(local_radius)
 candidate=Vector3(arena.x,from.y,arena.y)
 var min_gap:float=duel_spacing*0.86
 var offset:Vector3=candidate-other.visual_root.global_position
 offset.y=0
 # Slide tangentially instead of overlapping or teleporting through the rival.
 if offset.length()<min_gap:
  var outward=offset.normalized() if offset.length_squared()>0.0001 else -toward
  candidate=other.visual_root.global_position+outward*min_gap
  candidate.y=from.y
  if Vector2(candidate.x,candidate.z).length()>local_radius: candidate=from
 actor.visual_root.global_position=candidate
 actor.walk_velocity=(candidate-from)/maxf(dt,0.0001)

func follow_duel_camera(delta:float):
 var a:Vector3=visual_root.global_position
 var b:Vector3=rival.visual_root.global_position
 var center=(a+b)*0.5
 if camera.fov>60:
  var head=sk.find_bone("J_Bip_C_Head") if vrm_mode else sk.find_bone("head")
  var eye=sk.get_bone_global_rest(head).origin if head>=0 else Vector3(0,1.38,0)
  var forward=-visual_root.global_basis.z
  camera.global_position=sk.to_global(eye)+Vector3.UP*0.08+forward*0.13
  camera.look_at(camera.global_position+forward+Vector3.DOWN*0.22)
 else:
  var direction=(b-a).normalized()
  var side=direction.cross(Vector3.UP)
  var target=center+side*(2.7+maxf(0,a.distance_to(b)-duel_spacing)*0.55)+Vector3.UP*1.35
  camera.global_position=camera.global_position.lerp(target,1-exp(-7.0*delta))
  camera.look_at(center+Vector3.UP*0.83)

func movement_test_step():
 if frame_count<15: return
 if movement_stage==0:
  movement_start=visual_root.global_position
  check(receive_packet('{"v":1,"kind":"motion","seq":1,"age_ms":0,"x":0,"z":-1}'),"fresh backward command")
  check(not receive_packet('{"v":1,"kind":"motion","seq":1,"age_ms":0,"x":1,"z":1}'),"duplicate motion rejected")
  check(not receive_packet('{"v":1,"kind":"motion","seq":2,"age_ms":351,"x":0,"z":1}'),"stale motion rejected")
  check(not receive_packet('{"v":1,"kind":"motion","seq":2,"age_ms":0,"x":2,"z":0}'),"bad axis rejected")
  movement_stage=1;movement_frame=frame_count
 elif movement_stage==1:
  for leg in ["left_leg","right_leg"]:
   if measurements.has(leg): measured_lift=maxf(measured_lift,measurements[leg][2].y-mapped_goal(leg,REST[leg]).y)
  if frame_count-movement_frame<18: return
  check(visual_root.global_position.distance_to(movement_start)>0.18,"actual backward motion")
  check(measured_lift>0.015,"solved foot lifts above rest while moving")
  check(gait_phase>0.2,"foot cycle advanced")
  motion_expire=Time.get_ticks_msec()-1
  movement_stage=2;movement_frame=frame_count
 elif movement_stage==2 and frame_count-movement_frame>=18:
  check(walk_velocity.length()<0.01 and motion_axis==Vector2.ZERO,"expired movement stops")
  action("PUNCH")
  movement_stage=3
 elif movement_stage==3 and mode=="GUARD":
  check(fight.health[1]==100,"moving out of range prevents contact")
  check(receive_packet('{"v":1,"kind":"motion","seq":3,"age_ms":0,"x":0,"z":1}'),"fresh approach")
  movement_stage=4;movement_frame=frame_count
 elif movement_stage==4 and frame_count-movement_frame>=55:
  # The fixture uses accelerated fixed FPS; renew the fresh command within
  # the test stage, then explicitly release. Test the actual pair positions.
  var dist=visual_root.global_position.distance_to(rival.visual_root.global_position)
  check(dist>=duel_spacing*0.86-0.002 and dist<=duel_spacing*1.15,"approach stops before overlap")
  receive_packet('{"v":1,"kind":"motion","seq":4,"age_ms":0,"x":0,"z":0}')
  movement_stage=5;movement_frame=frame_count
 elif movement_stage==5 and frame_count-movement_frame>=12:
  action("PUNCH")
  movement_stage=6
 elif movement_stage==6 and fight.health[1]<100:
  check(fight.health[1]==90,"moved fighter punch damages once")
  check(rival.hit_timer>0,"rival enters hit reaction")
  rival.action("PUNCH")
  check(rival.mode=="GUARD","hit reaction blocks immediate attack")
  movement_stage=7;movement_frame=frame_count
 elif movement_stage==7 and frame_count-movement_frame>=5:
  check(rival.chest_index>=0,"reaction bone mapped")
  if rival.chest_index>=0:
   var bend:float=rival.chest_rest.angle_to(rival.sk.get_bone_pose_rotation(rival.chest_index))
   check(bend>0.025,"actual chest bone recoil")
   print("Recoil angle rad: ",bend,"; foot lift: ",measured_lift)
  movement_stage=8
 elif movement_stage==8 and mode=="GUARD" and rival.hit_timer<=0:
  check(fight.health[1]==90,"no duplicate damage")
  rival.action("PUNCH")
  check(rival.mode=="PUNCH","reaction recovery permits next move")
  print("MOVEMENT LAB: ","PASS" if failures.is_empty() else failures)
  get_tree().quit(0 if failures.is_empty() else 1)
 elif frame_count>800:
  push_error("Movement test timeout, stage "+str(movement_stage))
  get_tree().quit(1)

func make_mobile_ui():
 var layer=CanvasLayer.new()
 layer.layer=5
 add_child(layer)
 mobile_ui=preload("res://mobile_controls.gd").new()
 layer.add_child(mobile_ui)
 mobile_ui.command.connect(on_mobile_command)
func on_mobile_command(name:String):
 if name=="VIEW":
  if camera.fov<60: first_person()
  else: third_person()
 elif name=="REMATCH":
  if fight.winner!=-1: reset_duel()
 else: action(name)
func test_touch(index:int,pos:Vector2,pressed:bool):
 var event=InputEventScreenTouch.new()
 event.index=index
 event.position=pos
 event.pressed=pressed
 get_viewport().push_input(event,true)
func mobile_test_step():
 if frame_count<15: return
 if mobile_stage==0:
  if not mobile_proof.is_empty(): capture_mobile_proof()
  mobile_ui.layout()
  mobile_start=visual_root.global_position
  test_touch(0,mobile_ui.stick_center+Vector2(0,mobile_ui.stick_radius*0.8),true)
  mobile_stage=1;mobile_frame=frame_count
 elif mobile_stage==1 and frame_count-mobile_frame>=18:
  check(visual_root.global_position.distance_to(mobile_start)>0.12,"touch joystick drives actual movement")
  test_touch(0,mobile_ui.stick_center,false)
  mobile_stage=2;mobile_frame=frame_count
 elif mobile_stage==2 and frame_count-mobile_frame>=18:
  check(mobile_ui.axis==Vector2.ZERO and walk_velocity.length()<0.02,"touch release stops movement")
  test_touch(1,mobile_ui.registered.VIEW[0],true)
  test_touch(1,mobile_ui.registered.VIEW[0],false)
  mobile_stage=3;mobile_frame=frame_count
 elif mobile_stage==3 and frame_count-mobile_frame>=3:
  check(camera.fov>60,"touch view switches FPV")
  visual_root.position=Vector3.ZERO
  test_touch(2,mobile_ui.registered.PUNCH[0],true)
  test_touch(2,mobile_ui.registered.PUNCH[0],false)
  mobile_stage=4;mobile_frame=frame_count
 elif mobile_stage==4 and frame_count-mobile_frame>=45:
  check(fight.health[1]==90,"touch attack damages rival")
  test_touch(3,mobile_ui.stick_center+Vector2(0,-mobile_ui.stick_radius*0.8),true)
  mobile_stage=5;mobile_frame=frame_count
 elif mobile_stage==5 and frame_count-mobile_frame>=2:
  check(mobile_ui.stick_id==3,"second touch accepted")
  mobile_ui._notification(NOTIFICATION_APPLICATION_PAUSED)
  check(mobile_ui.axis==Vector2.ZERO and mobile_ui.stick_id==-1,"pause releases all touch input")
  print("MOBILE TOUCH LAB: ","PASS" if failures.is_empty() else failures)
  get_tree().quit(0 if failures.is_empty() else 1)
 elif frame_count>300:
  get_tree().quit(1)

func capture_mobile_proof():
 await RenderingServer.frame_post_draw
 var im=get_viewport().get_texture().get_image()
 if im!=null and not im.is_empty():
  im.save_png(mobile_proof)

func _on_js_online(args:Array):
 if args.size()==1 and args[0] is String: receive_online_packet(args[0])
func valid_online_fighter(x)->bool:
 if not x is Array or x.size()!=11: return false
 for i in [0,1,2,3,4,7]:
  if not finite_number(x[i]):return false
 return absf(x[0])<=8 and absf(x[1])<=8 and absf(x[2])<=20 and x[3]>=0 and x[3]<=100 and x[4]>=0 and x[4]<=100 and x[7]>=0 and x[7]<=1 and x[6] in ["none","left_punch","right_punch","heavy_strike","special","block","strong_guard","dodge_left","dodge_right"]
func receive_online_packet(raw:String)->bool:
 # These messages are presentation only. No server event or score is
 # generated by this function or by a local rig contact in online mode.
 if not duel_mode or fight==null or rival==null or raw.length()>4096:return false
 var p=JSON.parse_string(raw)
 if not p is Dictionary or p.get("v")!=1 or not finite_number(p.get("seq")) or p.seq!=floor(p.seq) or p.seq<=online_seq:return false
 if p.get("kind")=="status":
  if not p.get("status") is String:return false
  online_mode=true
  online_seq=int(p.seq)
  online_status=p.status.substr(0,70)
  online_phase="lobby"
  online_countdown=0
  online_match=""
  clear_online_effects(true)
  for actor in [self,rival]:
   actor.mode="GUARD"
   actor.queued_action.clear()
   actor.walk_velocity=Vector3.ZERO
  rival.visual_root.visible=false
  for shot in projectiles:
   for ball in shot.balls: ball.queue_free()
  projectiles.clear()
  return true
 if p.get("kind")!="state" or not valid_online_fighter(p.get("a")) or (p.get("b")!=null and not valid_online_fighter(p.b)):return false
 if not p.get("arena") in ["mountain_dojo","sky_shrine","dark_arena","amber_aqueduct","frostbell_monastery"] or not p.get("phase") in ["lobby","fighting","ended"]:return false
 if not finite_number(p.get("round")) or not finite_number(p.get("countdown")) or p.countdown<0 or p.countdown>3:return false
 var reset:bool=not online_mode or online_match!=str(p.get("match","")) or online_round!=int(p.round) or online_phase!="fighting" or p.countdown>0
 if reset: clear_online_effects(true)
 online_mode=true
 online_seq=int(p.seq)
 online_match=str(p.get("match",""))
 online_arena=p.arena
 if arena_current==online_arena and not arena_loading.is_empty() and arena_loading!=online_arena:
  arena_generation+=1
  arena_loading=""
 if arena_current!=online_arena and arena_loading!=online_arena: request_arena(online_arena)
 online_round=int(p.round)
 online_countdown=int(p.countdown)
 online_phase=p.phase
 online_status="Waiting for opponent" if p.b==null else "Match ended" if p.phase=="ended" else "Starting" if p.countdown>0 else "Fighting"
 apply_online_fighter(self,p.a,0,reset)
 rival.visual_root.visible=p.b!=null
 if p.b!=null: apply_online_fighter(rival,p.b,1,reset)
 if p.b!=null and online_phase=="fighting" and online_countdown==0:
  sync_online_effects(p.get("spells",[]),p.get("events",[]))
 else: clear_online_effects(false)
 lab_send({"kind":"online_ack","seq":online_seq,"arena":online_arena,"round":online_round,"phase":online_phase,"countdown":online_countdown,"health":fight.health,"chi":fight.meter,"moves":[mode,rival.mode],"position":[visual_root.global_position.x,visual_root.global_position.z],"opponent":rival.visual_root.visible,"spell_count":online_orbs.size(),"impact_count":online_impact_count,"arena_ready":arena_current==online_arena})
 return true
func apply_online_fighter(actor:Node3D,data:Array,id:int,snap:bool):
 var old:Vector3=actor.visual_root.global_position
 var pos=Vector3(float(data[0])*0.4,0,float(data[1])*0.4)
 actor.online_target=pos
 actor.online_yaw=float(data[2])+PI-actor.rotation.y
 if snap or old.distance_to(pos)>0.9 or online_phase!="fighting":
  actor.visual_root.global_position=pos
  actor.visual_root.rotation.y=actor.online_yaw
  actor.walk_velocity=Vector3.ZERO
 fight.health[id]=int(data[3])
 fight.meter[id]=int(data[4])
 fight.reserve[id]=data[5]==true
 actor.charge=fight.meter[id]
 var moves={"left_punch":"LEFT_PUNCH","right_punch":"PUNCH","heavy_strike":"KICK","special":"CHI","block":"BLOCK","strong_guard":"BLOCK"}
 var next_mode:String=moves.get(data[6],"BLOCK" if data[8]==true else "GUARD")
 actor.online_target_progress=0.5 if next_mode=="BLOCK" else float(data[7])
 if snap or actor.mode!=next_mode or actor.online_target_progress<actor.elapsed-0.25:
  actor.elapsed=actor.online_target_progress
 actor.mode=next_mode
 actor.duration=1.0
 if data[9]==true and actor.hit_timer<=0:
  actor.hit_timer=0.22
  actor.hit_strength=0.12

# Remote visual effects consume authoritative snapshots only. No HP or Chi
# changes are made here. One server spell is represented by two emissive orbs.
func clear_online_effects(reset:bool):
 for shot in online_orbs.values():
  for ball in shot.balls: ball.queue_free()
 online_orbs.clear()
 for effect in online_impact: effect.node.queue_free()
 online_impact.clear()
 if reset:
  online_event_max=0
  online_impact_count=0

func valid_effect_row(row, size:int)->bool:
 if not row is Array or row.size()!=size:return false
 for value in row:
  if not finite_number(value):return false
 return row[0]>=1 and row[0]<=9007199254740991 and row[0]==floor(row[0]) and (row[1]==0 or row[1]==1) and (row[2]==0 or row[2]==1) and row[1]!=row[2] and absf(row[3])<=8 and absf(row[4])<=8

func new_online_orb(owner:int)->MeshInstance3D:
 if online_spell_mesh==null:
  online_spell_mesh=SphereMesh.new()
  online_spell_mesh.radius=0.10
  online_spell_mesh.height=0.20
  online_spell_mesh.radial_segments=16
  online_spell_mesh.rings=8
  for hue in [Color("#67e4ff"),Color("#ffab52")]:
   var material=StandardMaterial3D.new()
   material.albedo_color=hue
   material.emission_enabled=true
   material.emission=hue
   material.emission_energy_multiplier=2.0
   online_spell_materials.append(material)
 var ball=MeshInstance3D.new()
 ball.mesh=online_spell_mesh
 ball.material_override=online_spell_materials[owner]
 ball.cast_shadow=GeometryInstance3D.SHADOW_CASTING_SETTING_OFF
 add_child(ball)
 return ball

func sync_online_effects(spells,events):
 var active={}
 if spells is Array:
  for row in spells.slice(0,8):
   if not valid_effect_row(row,5):continue
   var sid=int(row[0])
   if active.has(sid):continue
   active[sid]=true
   var pos=Vector3(float(row[3])*0.4,1.24,float(row[4])*0.4)
   if not online_orbs.has(sid):
    var balls=[new_online_orb(int(row[1])),new_online_orb(int(row[1]))]
    online_orbs[sid]={"balls":balls,"pos":pos,"target":pos,"owner":int(row[1]),"victim":int(row[2]),"age":0.0}
    for j in range(2): balls[j].global_position=pos+Vector3((j*2-1)*0.14,0,0)
   else: online_orbs[sid].target=pos
 for sid in online_orbs.keys():
  if not active.has(sid):
   for ball in online_orbs[sid].balls:ball.queue_free()
   online_orbs.erase(sid)
 if events is Array:
  var fresh=[]
  for row in events.slice(0,12):
   if valid_effect_row(row,6) and (row[5]==0 or row[5]==15 or row[5]==30) and int(row[0])>online_event_max: fresh.append(row)
  fresh.sort_custom(func(a,b):return a[0]<b[0])
  for row in fresh:
   if int(row[0])<=online_event_max:continue
   online_event_max=int(row[0])
   if row[5]==0:continue
   online_impact_count+=1
   if online_impact.size()>=8: online_impact.pop_front().node.queue_free()
   var pulse=new_online_orb(int(row[1]))
   pulse.global_position=Vector3(float(row[3])*0.4,1.24,float(row[4])*0.4)
   online_impact.append({"node":pulse,"age":0.0})
   lab_send({"kind":"online_chi_impact","id":int(row[0]),"actor":int(row[1]),"damage":int(row[5])})

func update_online_effects(delta:float):
 for shot in online_orbs.values():
  shot.age+=delta
  shot.pos=shot.pos.lerp(shot.target,1-exp(-28*delta))
  var victim=rival if shot.victim==1 else self
  var direction:Vector3=victim.visual_root.global_position-shot.pos
  direction.y=0
  var offset=direction.normalized().cross(Vector3.UP)*0.14
  for j in range(2):
   shot.balls[j].global_position=shot.pos+offset*(j*2-1)+Vector3.UP*0.035*sin(shot.age*16+j*PI)
   shot.balls[j].scale=Vector3.ONE*(1.0+0.12*sin(shot.age*19+j*PI))
 for i in range(online_impact.size()-1,-1,-1):
  var effect=online_impact[i]
  effect.age+=delta
  effect.node.scale=Vector3.ONE*(1.0+4.0*effect.age)
  if effect.age>=0.23:
   effect.node.queue_free()
   online_impact.remove_at(i)

func request_arena(id:String):
 if not ARENA_VISUALS.has(id) or arena_current==id or arena_loading==id:return
 if arena_failed==id and (arena_attempts>=2 or Time.get_ticks_msec()<arena_retry_at):return
 if arena_failed!=id: arena_attempts=0
 arena_attempts+=1
 arena_generation+=1
 var generation=arena_generation
 arena_loading=id
 if not arena_dir.is_empty():
  var path=arena_dir.path_join(id+".glb")
  var bytes=FileAccess.get_file_as_bytes(path)
  finish_arena_load(id,generation,bytes)
 elif OS.has_feature("web"):
  var window=JavaScriptBridge.get_interface("window")
  if window.palmstrikeArenaRequest==null:
   mark_arena_failure(id,"browser arena loader missing")
  else:
   window.palmstrikeArenaRequest(id,generation)
 else: arena_loading=""

func _on_web_arena(args:Array):
 if args.size()!=3 or not args[0] is String or not finite_number(args[1]):return
 var id:String=args[0]
 var gen:int=int(args[1])
 if gen!=arena_generation or id!=arena_loading:return
 if args[2] is String:
  mark_arena_failure(id,args[2])
  return
 var bytes:PackedByteArray
 if args[2] is PackedByteArray:bytes=args[2]
 elif args[2] is JavaScriptObject and JavaScriptBridge.is_js_buffer(args[2]):
  bytes=JavaScriptBridge.js_buffer_to_packed_byte_array(args[2])
 else:
  mark_arena_failure(id,"invalid browser buffer")
  return
 call_deferred("finish_arena_load",id,gen,bytes)

func finish_arena_load(id:String,generation:int,bytes:PackedByteArray):
 if generation!=arena_generation:return
 arena_loading=""
 if bytes.size()!=int(ARENA_VISUALS[id][7]):
  mark_arena_failure(id,"asset length mismatch")
  return
 var doc=GLTFDocument.new()
 var state=GLTFState.new()
 if doc.append_from_buffer(bytes,"",state)!=OK:
  mark_arena_failure(id,"GLB import failed")
  return
 var scene=doc.generate_scene(state)
 if scene==null:
  mark_arena_failure(id,"GLB scene missing")
  return
 var meshes=inspect_arena_meshes(scene)
 if meshes[0]<int(ARENA_VISUALS[id][6]) or meshes[1]<=0:
  scene.free()
  mark_arena_failure(id,"empty or incomplete geometry")
  return
 if arena_root!=null:
  remove_child(arena_root)
  arena_root.queue_free()
 arena_root=Node3D.new()
 arena_root.name="VisualArena_"+id
 add_child(arena_root)
 arena_root.scale=Vector3.ONE*0.4
 arena_root.add_child(scene)
 arena_fallback.visible=false
 arena_current=id
 frame_ignore_until=Time.get_ticks_msec()+1800
 arena_failed=""
 arena_attempts=0
 if OS.has_feature("web"): JavaScriptBridge.get_interface("window").palmstrikeRigArenaReady=id
 configure_arena_light(id)
 print("ARENA READY ",id," meshes=",meshes[0]," surfaces=",meshes[1])
 lab_send({"kind":"arena_ready","arena":id,"meshes":meshes[0],"surfaces":meshes[1],"bytes":bytes.size()})

func mark_arena_failure(id:String,reason:String):
 arena_loading=""
 arena_failed=id
 arena_retry_at=Time.get_ticks_msec()+5000
 lab_send({"kind":"arena_error","arena":id,"reason":reason})
func inspect_arena_meshes(node:Node)->Array:
 var count=0
 var surfaces=0
 if node is MeshInstance3D and node.mesh!=null:
  count=1
  surfaces=node.mesh.get_surface_count()
 for child in node.get_children():
  var r=inspect_arena_meshes(child)
  count+=int(r[0]);surfaces+=int(r[1])
 return [count,surfaces]

func rgb_hex(v:int)->Color:
 return Color.hex((v<<8)|255)
func configure_arena_light(id:String):
 var cfg=ARENA_VISUALS[id]
 if arena_environment==null:
  var world=WorldEnvironment.new()
  arena_environment=Environment.new()
  world.environment=arena_environment
  add_child(world)
 var sky=Sky.new()
 var sky_mat=ProceduralSkyMaterial.new()
 sky_mat.sky_top_color=rgb_hex(cfg[1])
 sky_mat.sky_horizon_color=rgb_hex(cfg[2])
 sky_mat.ground_horizon_color=rgb_hex(cfg[2])
 sky_mat.ground_bottom_color=rgb_hex(cfg[3]).darkened(0.45)
 sky.sky_material=sky_mat
 arena_environment.sky=sky
 arena_environment.background_mode=Environment.BG_SKY
 arena_environment.ambient_light_source=Environment.AMBIENT_SOURCE_COLOR
 arena_environment.ambient_light_color=rgb_hex(cfg[2]).lerp(Color.WHITE,0.45)
 arena_environment.ambient_light_energy=0.58
 arena_sun.light_color=rgb_hex(cfg[4])
 arena_sun.light_energy=float(cfg[5])*0.53

func run_arena_test():
 if frame_count<10 or arena_test_busy:return
 var ids=ARENA_VISUALS.keys()
 if arena_test_index>=ids.size():
  print("ALL FIVE ARENA IMPORTS: ","PASS" if failures.is_empty() else failures)
  get_tree().quit(0 if failures.is_empty() else 1)
  return
 if arena_test_wait==0:
  request_arena(ids[arena_test_index])
  check(arena_current==ids[arena_test_index] and not arena_fallback.visible,"arena loaded "+str(ids[arena_test_index]))
  arena_test_wait=frame_count
  # Wide first-person-like view of the original architectural backdrop.
  camera.position=Vector3(0,1.28,1.2)
  camera.fov=83
  camera.look_at(Vector3(0,0.95,-4.0))
 elif frame_count-arena_test_wait>=4:
  if not arena_test_proof.is_empty():
   arena_test_busy=true
   capture_arena_test(ids[arena_test_index])
  else:
   arena_test_index+=1
   arena_test_wait=0
func capture_arena_test(id:String):
 await RenderingServer.frame_post_draw
 var im=get_viewport().get_texture().get_image()
 if im!=null and not im.is_empty():im.save_png(arena_test_proof.path_join(id+".png"))
 arena_test_index+=1
 arena_test_wait=0
 arena_test_busy=false
