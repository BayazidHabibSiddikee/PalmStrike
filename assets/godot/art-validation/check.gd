extends SceneTree

var meshes := 0
var surfaces := 0
var triangles := 0
var textured := 0
var bounds := AABB()
var first := true

func inspect_node(n: Node) -> void:
    if n is MeshInstance3D:
        meshes += 1
        var m: Mesh = n.mesh
        if m != null:
            for i in range(m.get_surface_count()):
                surfaces += 1
                var arr = m.surface_get_arrays(i)
                var indices: PackedInt32Array = arr[Mesh.ARRAY_INDEX]
                var vertices: PackedVector3Array = arr[Mesh.ARRAY_VERTEX]
                triangles += int((indices.size() if indices.size() > 0 else vertices.size()) / 3.0)
                var material = m.surface_get_material(i)
                if material is StandardMaterial3D and material.albedo_texture != null:
                    textured += 1
            var a: AABB = n.transform * m.get_aabb()
            bounds = a if first else bounds.merge(a)
            first = false
    for child in n.get_children():
        inspect_node(child)

func _initialize() -> void:
    var doc = GLTFDocument.new()
    var state = GLTFState.new()
    var args := OS.get_cmdline_user_args()
    if args.size() != 1:
        printerr("Pass the absolute path to obsidian-courtyard.glb after --")
        quit(4)
        return
    var err = doc.append_from_file(args[0], state)
    if err != OK:
        printerr("GLTF import failed: ", err)
        quit(1)
        return
    var model = doc.generate_scene(state)
    if model == null:
        printerr("No generated scene")
        quit(2)
        return
    inspect_node(model)
    print("Godot GLTF: meshes=",meshes," surfaces=",surfaces," triangles=",triangles," textured=",textured," bounds=",bounds)
    var passed = meshes >= 12 and meshes <= 30 and triangles >= 15000 and triangles <= 35000 and textured > 0
    model.free()
    quit(0 if passed else 3)
