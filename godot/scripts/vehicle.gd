extends CharacterBody3D
class_name BadmaashVehicle

@export var vehicle_name: String = "Vehicle"
@export var max_speed: float = 28.0
@export var accel: float = 16.0
@export var brake_force: float = 26.0
@export var steer_rate: float = 2.6
@export var is_bike: bool = false

var speed: float = 0.0
var steer_angle: float = 0.0
var wheel_spin: float = 0.0
var wheels: Array[Node3D] = []
var body_mount: Node3D
var rider_mount: Node3D
var head_spot: SpotLight3D = null
var _head_mat: StandardMaterial3D = null
var _tail_mat: StandardMaterial3D = null
var _last_speed: float = 0.0

func setup(model_path: String, v_name: String, max_spd: float, bike: bool, target_len: float = 4.2, rot_y: float = 0.0, fix_mint_pbr: bool = false) -> void:
	vehicle_name = v_name
	max_speed = max_spd
	is_bike = bike

	var col := CollisionShape3D.new()
	var box := BoxShape3D.new()
	var box_w: float = 0.92 if bike else 1.88
	var box_h: float = 1.25 if bike else 1.48
	box.size = Vector3(box_w, box_h, target_len * 0.92)
	col.shape = box
	col.position = Vector3(0, box.size.y * 0.5, 0)
	add_child(col)

	body_mount = Node3D.new()
	add_child(body_mount)

	rider_mount = Node3D.new()
	rider_mount.position = Vector3(0, 0.56, -0.22) if bike else Vector3(0, 0.25, 0.2)
	body_mount.add_child(rider_mount)

	if ResourceLoader.exists(model_path):
		var packed: PackedScene = load(model_path) as PackedScene
		if packed:
			var inst: Node3D = packed.instantiate() as Node3D
			inst.rotation.y = rot_y
			body_mount.add_child(inst)
			PBRUtils.normalize_by_length(inst, target_len, 0.0)
			if fix_mint_pbr:
				PBRUtils.fix_mint_materials(inst, true, false)
			_collect_wheels(inst)

	# Grounded contact shadow decal (fills in where Mobile renderer has no SSAO)
	PBRUtils.attach_contact_shadow(self, (1.35 if bike else 2.55), target_len * 1.18, 0.03)

	# Subtle glowing headlight & brake-light lenses
	_attach_lights(target_len, bike)

func _attach_lights(target_len: float, bike: bool) -> void:
	_head_mat = StandardMaterial3D.new()
	_head_mat.albedo_color = Color(1.0, 0.96, 0.85)
	_head_mat.emission_enabled = true
	_head_mat.emission = Color(1.0, 0.94, 0.78)
	_head_mat.emission_energy_multiplier = 0.6

	_tail_mat = StandardMaterial3D.new()
	_tail_mat.albedo_color = Color(0.85, 0.12, 0.10)
	_tail_mat.emission_enabled = true
	_tail_mat.emission = Color(1.0, 0.12, 0.08)
	_tail_mat.emission_energy_multiplier = 0.5

	var z_front: float = target_len * 0.45
	var z_rear: float = -target_len * 0.45
	var y_l: float = 0.82 if bike else 0.72
	var offsets: Array[float] = [0.0] if bike else [-0.62, 0.62]

	for ox in offsets:
		var hl := MeshInstance3D.new()
		var hbm := BoxMesh.new()
		hbm.size = Vector3(0.22 if bike else 0.34, 0.14, 0.08)
		hl.mesh = hbm
		hl.material_override = _head_mat
		hl.position = Vector3(ox, y_l, z_front)
		body_mount.add_child(hl)

		var tl := MeshInstance3D.new()
		var tbm := BoxMesh.new()
		tbm.size = Vector3(0.22 if bike else 0.36, 0.12, 0.08)
		tl.mesh = tbm
		tl.material_override = _tail_mat
		tl.position = Vector3(ox, y_l + 0.04, z_rear)
		body_mount.add_child(tl)

	# Mobile-fast active headlight cone (enabled only when player drives at sunset/night)
	head_spot = SpotLight3D.new()
	head_spot.light_color = Color(1.0, 0.93, 0.78)
	head_spot.light_energy = 5.5
	head_spot.spot_range = 36.0
	head_spot.spot_angle = 36.0
	head_spot.shadow_enabled = false
	head_spot.position = Vector3(0.0, y_l + 0.15, z_front)
	head_spot.rotation_degrees = Vector3(-8.0, 180.0, 0.0)
	head_spot.visible = false
	body_mount.add_child(head_spot)

func set_headlights_on(on: bool) -> void:
	if head_spot:
		head_spot.visible = on
	if _head_mat:
		_head_mat.emission_energy_multiplier = 3.2 if on else 0.55

func _collect_wheels(node: Node) -> void:
	if node is Node3D and "wheel" in node.name.to_lower():
		wheels.append(node as Node3D)
		return # avoid double-spinning multi-primitive child meshes
	for child in node.get_children():
		_collect_wheels(child)

func drive(delta: float, throttle: float, steer_input: float) -> void:
	_last_speed = speed
	var braking: bool = false
	if throttle > 0.05:
		speed = move_toward(speed, max_speed * throttle, accel * delta)
	elif throttle < -0.05:
		if speed > 0.5:
			speed = move_toward(speed, 0.0, brake_force * delta)
			braking = true
		else:
			speed = move_toward(speed, -max_speed * 0.36, accel * 0.7 * delta)
	else:
		speed = move_toward(speed, 0.0, 6.2 * delta)

	# Speed-dependent steering sensitivity for realistic high-speed stability
	var spd_ratio: float = clampf(absf(speed) / max_speed, 0.0, 1.0)
	var max_steer: float = lerp(0.50, 0.24, spd_ratio)
	steer_angle = lerp(steer_angle, -steer_input * max_steer, minf(1.0, delta * 7.5))

	if absf(speed) > 0.35:
		var dir_sign: float = 1.0 if speed >= 0.0 else -1.0
		rotation.y += steer_angle * steer_rate * dir_sign * minf(1.0, absf(speed) / 5.5) * delta

	var forward := Vector3(sin(rotation.y), 0.0, cos(rotation.y))
	velocity.x = forward.x * speed
	velocity.z = forward.z * speed
	velocity.y = -2.0 if is_on_floor() else velocity.y - 18.0 * delta
	move_and_slide()

	# Realistic suspension pitch (squat on acceleration, dive on braking) & bike lean / car body roll
	var long_accel: float = (speed - _last_speed) / maxf(delta, 0.001)
	var want_pitch: float = clampf(-long_accel * 0.0045, -0.06, 0.06)
	var want_roll: float = clampf(steer_input * spd_ratio * (0.36 if is_bike else 0.07), -0.36, 0.36)
	if body_mount:
		body_mount.rotation.x = lerp(body_mount.rotation.x, want_pitch, minf(1.0, delta * 8.0))
		body_mount.rotation.z = lerp(body_mount.rotation.z, want_roll, minf(1.0, delta * 8.0))

	if _tail_mat:
		_tail_mat.emission_energy_multiplier = 3.8 if braking else 0.55

	wheel_spin += speed * delta * 2.15
	for w in wheels:
		w.rotation.x = wheel_spin
