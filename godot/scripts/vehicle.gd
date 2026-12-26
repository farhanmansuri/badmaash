extends CharacterBody3D
class_name BadmaashVehicle

@export var vehicle_name: String = "Vehicle"
@export var max_speed: float = 28.0
@export var accel: float = 16.0
@export var brake_force: float = 24.0
@export var steer_rate: float = 2.6
@export var is_bike: bool = false

var speed: float = 0.0
var steer_angle: float = 0.0
var wheel_spin: float = 0.0
var wheels: Array[Node3D] = []
var body_mount: Node3D

func setup(model_path: String, v_name: String, max_spd: float, bike: bool, rot_y: float = 0.0, scale_f: float = 1.0) -> void:
	vehicle_name = v_name
	max_speed = max_spd
	is_bike = bike

	var col := CollisionShape3D.new()
	var box := BoxShape3D.new()
	box.size = Vector3(1.0, 1.3, 2.2) if bike else Vector3(1.9, 1.5, 4.1)
	col.shape = box
	col.position = Vector3(0, box.size.y * 0.5, 0)
	add_child(col)

	body_mount = Node3D.new()
	add_child(body_mount)

	if ResourceLoader.exists(model_path):
		var packed := load(model_path) as PackedScene
		if packed:
			var inst := packed.instantiate()
			inst.rotation.y = rot_y
			inst.scale = Vector3.ONE * scale_f
			body_mount.add_child(inst)
			_collect_wheels(inst)

func _collect_wheels(node: Node) -> void:
	if node is Node3D and "wheel" in node.name.to_lower():
		wheels.append(node)
		return # avoid double-spinning multi-primitive child meshes
	for child in node.get_children():
		_collect_wheels(child)

func drive(delta: float, throttle: float, steer_input: float) -> void:
	if throttle > 0.05:
		speed = move_toward(speed, max_speed * throttle, accel * delta)
	elif throttle < -0.05:
		if speed > 0.5:
			speed = move_toward(speed, 0.0, brake_force * delta)
		else:
			speed = move_toward(speed, -max_speed * 0.38, accel * 0.7 * delta)
	else:
		speed = move_toward(speed, 0.0, 6.5 * delta)

	steer_angle = lerp(steer_angle, -steer_input * 0.45, minf(1.0, delta * 7.0))
	if absf(speed) > 0.35:
		var dir_sign := 1.0 if speed >= 0.0 else -1.0
		rotation.y += steer_angle * steer_rate * dir_sign * minf(1.0, absf(speed) / 6.0) * delta

	var forward := Vector3(sin(rotation.y), 0.0, cos(rotation.y))
	velocity.x = forward.x * speed
	velocity.z = forward.z * speed
	velocity.y = -2.0 if is_on_floor() else velocity.y - 18.0 * delta
	move_and_slide()

	if body_mount and is_bike:
		var want_roll := clampf(steer_input * (absf(speed) / max_speed) * 0.36, -0.36, 0.36)
		body_mount.rotation.z = lerp(body_mount.rotation.z, want_roll, minf(1.0, delta * 8.0))

	wheel_spin += speed * delta * 2.1
	for w in wheels:
		w.rotation.x = wheel_spin
