extends Node3D
class_name LivingCityAI

## Lightweight mobile-friendly living city manager:
## Spawns real civilian NPC GLBs, Indian street animals (cow, dog, cat), and animated flying birds.

var walkers: Array[Dictionary] = []
var birds: Array[Dictionary] = []
var _time: float = 0.0

const NPC_MODELS: Array[String] = [
	"res://models/npc_male_casual.glb",
	"res://models/npc_woman.glb",
	"res://models/npc_man.glb",
	"res://models/npc_biz_woman.glb",
	"res://models/npc_walker.glb",
]

func setup() -> void:
	_spawn_civilians()
	_spawn_animals()
	_spawn_birds()

func _spawn_civilians() -> void:
	# Sidewalk loop waypoints around central blocks
	var routes: Array = [
		[Vector3(-12.5, 0.24, -18), Vector3(-12.5, 0.24, 28)],
		[Vector3(12.5, 0.24, 28), Vector3(12.5, 0.24, -18)],
		[Vector3(-18, 0.24, 12.5), Vector3(22, 0.24, 12.5)],
		[Vector3(22, 0.24, -12.5), Vector3(-18, 0.24, -12.5)],
		[Vector3(-12.5, 0.24, 42), Vector3(-12.5, 0.24, 78)],
		[Vector3(12.5, 0.24, 78), Vector3(12.5, 0.24, 42)],
		[Vector3(-24, 0.24, 12.5), Vector3(-24, 0.24, -12.5)],
		[Vector3(24, 0.24, -12.5), Vector3(24, 0.24, 12.5)],
	]
	for i in range(routes.size()):
		var model_path: String = NPC_MODELS[i % NPC_MODELS.size()]
		if not ResourceLoader.exists(model_path):
			continue
		var packed: PackedScene = load(model_path) as PackedScene
		if packed == null:
			continue
		var holder := Node3D.new()
		var inst: Node3D = packed.instantiate() as Node3D
		holder.add_child(inst)
		PBRUtils.normalize_by_height(inst, 1.68 + float(i % 3) * 0.05, 0.0)
		PBRUtils.fix_mint_materials(inst, false, false)
		PBRUtils.attach_contact_shadow(holder, 0.9, 0.9, 0.025)

		var r: Array = routes[i]
		var start_p: Vector3 = r[0]
		var end_p: Vector3 = r[1]
		holder.position = start_p.lerp(end_p, float(i % 4) * 0.25)
		add_child(holder)

		walkers.append({
			"node": holder,
			"model": inst,
			"base_y": inst.position.y,
			"a": start_p,
			"b": end_p,
			"target_b": true,
			"speed": 1.35 + float(i % 3) * 0.22,
			"phase": float(i) * 1.4,
			"bob_amp": 0.045,
			"sway_amp": 0.05,
		})

func _spawn_animals() -> void:
	var specs: Array = [
		["res://models/animal_cow.glb", Vector3(14.5, 0.24, 22), Vector3(14.5, 0.24, 34), 1.42, 0.55, 1.9, 2.7],
		["res://models/animal_cow.glb", Vector3(-16.0, 0.24, -22), Vector3(-16.0, 0.24, -36), 1.38, 0.48, 1.8, 2.6],
		["res://models/animal_dog.glb", Vector3(13.8, 0.24, 15), Vector3(19.5, 0.24, 15), 0.58, 1.6, 0.65, 1.0],
		["res://models/animal_dog.glb", Vector3(-13.8, 0.24, 46), Vector3(-13.8, 0.24, 58), 0.55, 1.45, 0.65, 0.95],
		["res://models/animal_cat.glb", Vector3(-15.5, 0.24, 20), Vector3(-20.0, 0.24, 20), 0.34, 1.15, 0.45, 0.68],
	]
	for i in range(specs.size()):
		var s: Array = specs[i]
		var path: String = String(s[0])
		if not ResourceLoader.exists(path):
			continue
		var packed: PackedScene = load(path) as PackedScene
		if packed == null:
			continue
		var holder := Node3D.new()
		var inst: Node3D = packed.instantiate() as Node3D
		holder.add_child(inst)
		PBRUtils.normalize_by_height(inst, float(s[3]), 0.0)
		PBRUtils.fix_mint_materials(inst, false, false)
		PBRUtils.attach_contact_shadow(holder, float(s[5]), float(s[6]), 0.025)
		holder.position = s[1]
		add_child(holder)

		walkers.append({
			"node": holder,
			"model": inst,
			"base_y": inst.position.y,
			"a": s[1],
			"b": s[2],
			"target_b": true,
			"speed": float(s[4]),
			"phase": float(i) * 2.1,
			"bob_amp": 0.028,
			"sway_amp": 0.035,
		})

func _spawn_birds() -> void:
	var bird_specs: Array = [
		["res://models/bird_parrot.glb", Vector3(0, 22, 0), 22.0, 0.28, 0.0],
		["res://models/bird_parrot.glb", Vector3(6, 25, 14), 19.0, -0.34, 1.9],
		["res://models/bird_stork.glb", Vector3(-8, 30, -6), 28.0, 0.20, 3.2],
		["res://models/bird_stork.glb", Vector3(12, 33, 28), 32.0, -0.17, 4.7],
	]
	for b in bird_specs:
		var path: String = String(b[0])
		if not ResourceLoader.exists(path):
			continue
		var packed: PackedScene = load(path) as PackedScene
		if packed == null:
			continue
		var inst: Node3D = packed.instantiate() as Node3D
		PBRUtils.normalize_by_height(inst, 0.65, 0.0)
		PBRUtils.fix_mint_materials(inst, false, false)
		add_child(inst)
		var ap: AnimationPlayer = _find_anim_player(inst)
		if ap:
			var anims: PackedStringArray = ap.get_animation_list()
			if anims.size() > 0:
				var a_name: String = anims[0]
				var anim_res: Animation = ap.get_animation(a_name)
				if anim_res:
					anim_res.loop_mode = Animation.LOOP_LINEAR
				ap.play(a_name)
		birds.append({
			"node": inst,
			"center": b[1],
			"radius": float(b[2]),
			"speed": float(b[3]),
			"angle": float(b[4]),
		})

func _find_anim_player(node: Node) -> AnimationPlayer:
	if node is AnimationPlayer:
		return node as AnimationPlayer
	for child in node.get_children():
		var f: AnimationPlayer = _find_anim_player(child)
		if f:
			return f
	return null

func update_ai(delta: float, focus_pos: Vector3, max_active_dist: float) -> void:
	_time += delta
	for w in walkers:
		var node: Node3D = w["node"]
		var d_cam: float = node.global_position.distance_to(focus_pos)
		if d_cam > max_active_dist:
			node.visible = false
			continue
		node.visible = true

		var target: Vector3 = w["b"] if bool(w["target_b"]) else w["a"]
		var to_t: Vector3 = target - node.position
		to_t.y = 0.0
		var dist: float = to_t.length()
		if dist < 0.7:
			w["target_b"] = not bool(w["target_b"])
			target = w["b"] if bool(w["target_b"]) else w["a"]
			to_t = target - node.position
			to_t.y = 0.0
		var dir: Vector3 = to_t.normalized()
		var spd: float = float(w["speed"])
		node.position += dir * spd * delta
		var yaw: float = atan2(dir.x, dir.z)
		node.rotation.y = lerp_angle(node.rotation.y, yaw, minf(1.0, delta * 5.0))

		# Subtle organic gait bob & sway (only for nearby entities)
		if d_cam < 58.0:
			var model: Node3D = w["model"]
			var p: float = _time * spd * 4.5 + float(w["phase"])
			model.position.y = float(w["base_y"]) + absf(sin(p)) * float(w["bob_amp"])
			model.rotation.z = sin(p) * float(w["sway_amp"])

	for b in birds:
		var node: Node3D = b["node"]
		var ang: float = float(b["angle"]) + float(b["speed"]) * delta
		b["angle"] = ang
		var center: Vector3 = b["center"]
		var rad: float = float(b["radius"])
		var nx: float = center.x + cos(ang) * rad
		var nz: float = center.z + sin(ang) * rad
		var ny: float = center.y + sin(ang * 2.0) * 1.4
		var prev: Vector3 = node.position
		node.position = Vector3(nx, ny, nz)
		var vel: Vector3 = node.position - prev
		if vel.length_squared() > 0.0001:
			node.rotation.y = atan2(vel.x, vel.z)
