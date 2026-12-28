extends CharacterBody3D
class_name BadmaashPlayer

@export var walk_speed: float = 5.2
@export var run_speed: float = 9.4
@export var jump_velocity: float = 6.8

var gravity: float = ProjectSettings.get_setting("physics/3d/default_gravity")
var in_vehicle: bool = false
var is_riding_bike: bool = false
var anim_player: AnimationPlayer = null
var skeleton: Skeleton3D = null
var contact_shadow: MeshInstance3D = null
var _walk_anim: String = ""
var _run_anim: String = ""
var _time: float = 0.0
var _bones: Dictionary = {}
var _ik_pelvis_offset: float = 0.0

@onready var model_mount: Node3D = $ModelMount

func _ready() -> void:
	_load_player_model()

func _load_player_model() -> void:
	var path := "res://models/civilian_player.glb"
	if not ResourceLoader.exists(path):
		return
	var packed: PackedScene = load(path) as PackedScene
	if packed == null:
		return
	var inst: Node3D = packed.instantiate() as Node3D
	model_mount.add_child(inst)
	PBRUtils.normalize_by_height(inst, 1.74, 0.0)
	PBRUtils.fix_mint_materials(inst, false, false)
	contact_shadow = PBRUtils.attach_contact_shadow(self, 0.92, 0.92, 0.028)

	anim_player = _find_anim_player(inst)
	if anim_player:
		var list: PackedStringArray = anim_player.get_animation_list()
		for anim_name in list:
			var low: String = String(anim_name).to_lower()
			var anim_res: Animation = anim_player.get_animation(anim_name)
			if anim_res:
				anim_res.loop_mode = Animation.LOOP_LINEAR
			if "walk" in low:
				_walk_anim = String(anim_name)
			elif "run" in low:
				_run_anim = String(anim_name)
		if _walk_anim != "":
			anim_player.play(_walk_anim)
			anim_player.pause()

	skeleton = _find_skeleton(inst)
	if skeleton:
		_cache_bones()

func _cache_bones() -> void:
	_bones.clear()
	var count: int = skeleton.get_bone_count()
	for i in range(count):
		var bn: String = skeleton.get_bone_name(i).to_lower()
		if ("spine" in bn or "chest" in bn) and not _bones.has("spine"):
			_bones["spine"] = i
		elif ("left" in bn and ("upleg" in bn or "thigh" in bn or "hip" in bn)):
			_bones["l_thigh"] = i
		elif ("right" in bn and ("upleg" in bn or "thigh" in bn or "hip" in bn)):
			_bones["r_thigh"] = i
		elif ("left" in bn and ("leg" in bn or "calf" in bn or "shin" in bn)) and not ("upleg" in bn):
			_bones["l_shin"] = i
		elif ("right" in bn and ("leg" in bn or "calf" in bn or "shin" in bn)) and not ("upleg" in bn):
			_bones["r_shin"] = i
		elif ("left" in bn and ("foot" in bn or "ankle" in bn)):
			_bones["l_foot"] = i
		elif ("right" in bn and ("foot" in bn or "ankle" in bn)):
			_bones["r_foot"] = i
		elif ("left" in bn and ("upperarm" in bn or ("arm" in bn and not "fore" in bn and not "hand" in bn))):
			_bones["l_arm"] = i
		elif ("right" in bn and ("upperarm" in bn or ("arm" in bn and not "fore" in bn and not "hand" in bn))):
			_bones["r_arm"] = i
		elif ("left" in bn and ("forearm" in bn or "lowerarm" in bn)):
			_bones["l_fore"] = i
		elif ("right" in bn and ("forearm" in bn or "lowerarm" in bn)):
			_bones["r_fore"] = i

func _find_anim_player(node: Node) -> AnimationPlayer:
	if node is AnimationPlayer:
		return node as AnimationPlayer
	for child in node.get_children():
		var found: AnimationPlayer = _find_anim_player(child)
		if found:
			return found
	return null

func _find_skeleton(node: Node) -> Skeleton3D:
	if node is Skeleton3D:
		return node as Skeleton3D
	for child in node.get_children():
		var found: Skeleton3D = _find_skeleton(child)
		if found:
			return found
	return null

func set_riding_pose(active: bool) -> void:
	is_riding_bike = active
	if contact_shadow:
		contact_shadow.visible = not active
	if anim_player and active:
		anim_player.pause()
	if skeleton:
		skeleton.reset_bone_poses()
		if active:
			_apply_bike_pose()
	else:
		model_mount.rotation = Vector3(0.24 if active else 0.0, 0.0, 0.0)

func _apply_bone_rot(key: String, euler: Vector3) -> void:
	if skeleton and _bones.has(key):
		var idx: int = int(_bones[key])
		var q_rest: Quaternion = skeleton.get_bone_rest(idx).basis.get_rotation_quaternion()
		skeleton.set_bone_pose_rotation(idx, q_rest * Quaternion.from_euler(euler))

func _apply_bike_pose() -> void:
	# Natural forward-leaning seated sport-bike posture (hands forward, knees bent)
	_apply_bone_rot("spine", Vector3(0.32, 0.0, 0.0))
	_apply_bone_rot("l_thigh", Vector3(-1.05, 0.0, 0.24))
	_apply_bone_rot("r_thigh", Vector3(-1.05, 0.0, -0.24))
	_apply_bone_rot("l_shin", Vector3(1.18, 0.0, 0.0))
	_apply_bone_rot("r_shin", Vector3(1.18, 0.0, 0.0))
	_apply_bone_rot("l_arm", Vector3(-0.78, 0.0, -0.22))
	_apply_bone_rot("r_arm", Vector3(-0.78, 0.0, 0.22))
	_apply_bone_rot("l_fore", Vector3(-0.35, 0.0, 0.0))
	_apply_bone_rot("r_fore", Vector3(-0.35, 0.0, 0.0))

func _update_foot_ik(delta: float, is_idle: bool) -> void:
	# Raycast-based Ground Foot IK: adapts pelvis drop & knee/ankle bend to terrain slope
	if not skeleton or not is_on_floor() or in_vehicle:
		_ik_pelvis_offset = lerp(_ik_pelvis_offset, 0.0, minf(1.0, delta * 10.0))
		return

	var space: PhysicsDirectSpaceState3D = get_world_3d().direct_space_state
	var right_dir: Vector3 = global_transform.basis.x.normalized()
	var left_origin: Vector3 = global_position - right_dir * 0.16 + Vector3.UP * 0.72
	var right_origin: Vector3 = global_position + right_dir * 0.16 + Vector3.UP * 0.72

	var q_l := PhysicsRayQueryParameters3D.create(left_origin, left_origin + Vector3.DOWN * 1.15)
	q_l.exclude = [get_rid()]
	var q_r := PhysicsRayQueryParameters3D.create(right_origin, right_origin + Vector3.DOWN * 1.15)
	q_r.exclude = [get_rid()]

	var hit_l: Dictionary = space.intersect_ray(q_l)
	var hit_r: Dictionary = space.intersect_ray(q_r)
	if hit_l.is_empty() or hit_r.is_empty():
		return

	var pos_l: Vector3 = hit_l["position"]
	var pos_r: Vector3 = hit_r["position"]
	var norm_l: Vector3 = hit_l["normal"]
	var norm_r: Vector3 = hit_r["normal"]

	var dy_l: float = clampf(pos_l.y - global_position.y, -0.32, 0.25)
	var dy_r: float = clampf(pos_r.y - global_position.y, -0.32, 0.25)
	var target_drop: float = minf(dy_l, dy_r)
	_ik_pelvis_offset = lerp(_ik_pelvis_offset, target_drop, minf(1.0, delta * 12.0))

	if is_idle:
		# Bend the higher leg's thigh/knee so both feet plant naturally on uneven slopes
		var l_lift: float = clampf(dy_l - target_drop, 0.0, 0.30)
		var r_lift: float = clampf(dy_r - target_drop, 0.0, 0.30)
		_apply_bone_rot("l_thigh", Vector3(-l_lift * 1.8, 0.0, 0.0))
		_apply_bone_rot("l_shin", Vector3(l_lift * 2.2, 0.0, 0.0))
		_apply_bone_rot("r_thigh", Vector3(-r_lift * 1.8, 0.0, 0.0))
		_apply_bone_rot("r_shin", Vector3(r_lift * 2.2, 0.0, 0.0))

		var pitch_l: float = clampf(-norm_l.z * 0.45, -0.35, 0.35)
		var pitch_r: float = clampf(-norm_r.z * 0.45, -0.35, 0.35)
		_apply_bone_rot("l_foot", Vector3(pitch_l, 0.0, 0.0))
		_apply_bone_rot("r_foot", Vector3(pitch_r, 0.0, 0.0))

func move_player(delta: float, input_vec: Vector2, cam_yaw: float, jump_pressed: bool) -> void:
	if in_vehicle:
		return

	_time += delta
	if not is_on_floor():
		velocity.y -= gravity * delta
	elif jump_pressed:
		velocity.y = jump_velocity

	var mag: float = minf(1.0, input_vec.length())
	if mag > 0.08:
		var forward := Vector3(-sin(cam_yaw), 0.0, -cos(cam_yaw))
		var right := Vector3(cos(cam_yaw), 0.0, -sin(cam_yaw))
		var dir: Vector3 = (forward * input_vec.y + right * input_vec.x).normalized()
		var sprinting: bool = mag > 0.72
		var speed: float = run_speed if sprinting else walk_speed
		velocity.x = lerp(velocity.x, dir.x * speed * mag, minf(1.0, delta * 11.0))
		velocity.z = lerp(velocity.z, dir.z * speed * mag, minf(1.0, delta * 11.0))
		var target_yaw: float = atan2(dir.x, dir.z)
		rotation.y = lerp_angle(rotation.y, target_yaw, minf(1.0, delta * 11.0))

		if anim_player:
			var want: String = _run_anim if (sprinting and _run_anim != "") else _walk_anim
			if want != "":
				if anim_player.current_animation != want or not anim_player.is_playing():
					anim_player.play(want, 0.22)
				anim_player.speed_scale = clampf(mag * (1.15 if sprinting else 1.0), 0.7, 1.35)
		_update_foot_ik(delta, false)
		model_mount.position.y = lerp(model_mount.position.y, _ik_pelvis_offset, minf(1.0, delta * 10.0))
		model_mount.rotation.z = lerp(model_mount.rotation.z, 0.0, minf(1.0, delta * 8.0))
	else:
		velocity.x = lerp(velocity.x, 0.0, minf(1.0, delta * 13.0))
		velocity.z = lerp(velocity.z, 0.0, minf(1.0, delta * 13.0))
		if anim_player and anim_player.is_playing():
			anim_player.pause()
		_update_foot_ik(delta, true)
		# Subtle idle breathing motion + foot-IK pelvis drop
		model_mount.position.y = _ik_pelvis_offset + sin(_time * 2.4) * 0.014
		model_mount.rotation.z = sin(_time * 1.2) * 0.012
		if skeleton:
			_apply_bone_rot("l_arm", Vector3(0.08, 0.0, -0.18 + sin(_time * 2.0) * 0.02))
			_apply_bone_rot("r_arm", Vector3(0.08, 0.0, 0.18 - sin(_time * 2.0) * 0.02))

	move_and_slide()
