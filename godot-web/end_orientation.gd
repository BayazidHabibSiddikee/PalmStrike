extends SkeletonModifier3D
# Correct endpoint rotation independently of positional IK. Keep the IK
# solution's position unchanged. Rest bases are taken from the imported skin.
var rotations := {}
func _process_modification_with_delta(_delta: float):
 var sk=get_skeleton()
 if sk==null: return
 for idx in rotations:
  var pose=sk.get_bone_global_pose(idx)
  pose.basis=rotations[idx]
  sk.set_bone_global_pose(idx,pose)
