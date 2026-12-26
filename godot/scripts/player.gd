extends CharacterBody3D
class_name BadmaashPlayer

@export var walk_speed: float = 4.8
@export var run_speed: float = 8.8
@export var jump_velocity: float = 6.8

var gravity: float = ProjectSettings.get_setting("physics/3d/default_gravity")
var in_vehicle: bool = false
var anim_player: AnimationPlayer = null

@onready var model_mount: Node3D = $ModelMount

func _ready() -> void:
	_load_player_model()

func _load_player_model() -> void:
	var path := "res://models/civilian_player.glb"
	if not ResourceLoader.exists(path):
		return
	var packed := load(path) as PackedScene
	if packed == null:
		return
	var inst := packed.instantiate()
	model_mount.add_child(inst)
	anim_player = _find_anim_player(inst)
	if anim_player:
		var list := anim_player.get_animation_list()
		for anim_name in list:
			if "walk" in anim_name.to_lower():
				anim_player.play(anim_name)
				anim_player.pause()
				break

func _find_anim_player(node: Node) -> AnimationPlayer:
	if node is AnimationPlayer:
		return node
	for child in node.get_children():
		var found := _find_anim_player(child)
		if found:
			return found
	return null

func move_player(delta: float, input_vec: Vector2, cam_yaw: float, jump_pressed: bool) -> void:
	if in_vehicle:
		return

	if not is_on_floor():
		velocity.y -= gravity * delta
	elif jump_pressed:
		velocity.y = jump_velocity

	var mag := minf(1.0, input_vec.length())
	if mag > 0.08:
		var forward := Vector3(-sin(cam_yaw), 0.0, -cos(cam_yaw))
		var right := Vector3(cos(cam_yaw), 0.0, -sin(cam_yaw))
		var dir := (forward * input_vec.y + right * input_vec.x).normalized()
		var speed := run_speed if mag > 0.72 else walk_speed
		velocity.x = lerp(velocity.x, dir.x * speed * mag, minf(1.0, delta * 10.0))
		velocity.z = lerp(velocity.z, dir.z * speed * mag, minf(1.0, delta * 10.0))
		var target_yaw := atan2(dir.x, dir.z)
		rotation.y = lerp_angle(rotation.y, target_yaw, minf(1.0, delta * 10.0))
		if anim_player:
			var want := "run" if mag > 0.72 else "walk"
			for anim_name in anim_player.get_animation_list():
				if want in anim_name.to_lower():
					if anim_player.current_animation != anim_name:
						anim_player.play(anim_name)
					break
	else:
		velocity.x = lerp(velocity.x, 0.0, minf(1.0, delta * 12.0))
		velocity.z = lerp(velocity.z, 0.0, minf(1.0, delta * 12.0))
		if anim_player and anim_player.is_playing():
			anim_player.pause()

	move_and_slide()
