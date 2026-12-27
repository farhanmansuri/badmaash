extends Node3D

@onready var city_root: Node3D = $CityRoot
@onready var vehicles_root: Node3D = $VehiclesRoot
@onready var player: BadmaashPlayer = $Player
@onready var cam_pivot: Node3D = $CameraPivot
@onready var spring_arm: SpringArm3D = $CameraPivot/SpringArm3D
@onready var joystick: TouchJoystick = $HUD/Joystick
@onready var status_label: Label = $HUD/StatusLabel
@onready var btn_gas: Button = $HUD/ActionButtons/BtnGas
@onready var btn_brake: Button = $HUD/ActionButtons/BtnBrake
@onready var btn_jump: Button = $HUD/ActionButtons/BtnJump
@onready var btn_vehicle: Button = $HUD/ActionButtons/BtnVehicle

var vehicles: Array[BadmaashVehicle] = []
var active_vehicle: BadmaashVehicle = null
var cam_yaw: float = PI
var cam_pitch: float = -0.28
var _orbit_touch: int = -1
var _last_touch_pos: Vector2 = Vector2.ZERO
var _jump_queued: bool = false

func _ready() -> void:
	_build_city()
	_spawn_vehicles()
	btn_jump.pressed.connect(func(): _jump_queued = true)
	btn_vehicle.pressed.connect(_toggle_vehicle)

func _build_city() -> void:
	# Ground asphalt plane
	var ground := StaticBody3D.new()
	var g_mesh := MeshInstance3D.new()
	var g_box := BoxMesh.new()
	g_box.size = Vector3(260, 0.5, 260)
	g_mesh.mesh = g_box
	var asphalt := StandardMaterial3D.new()
	asphalt.albedo_color = Color(0.16, 0.165, 0.175)
	asphalt.roughness = 0.86
	g_mesh.material_override = asphalt
	var g_col := CollisionShape3D.new()
	var g_shape := BoxShape3D.new()
	g_shape.size = g_box.size
	g_col.shape = g_shape
	ground.add_child(g_mesh)
	ground.add_child(g_col)
	ground.position = Vector3(0, -0.25, 0)
	city_root.add_child(ground)

	# Yellow dashed center lane lines
	var dash_mat := StandardMaterial3D.new()
	dash_mat.albedo_color = Color(0.95, 0.78, 0.24)
	dash_mat.roughness = 0.75
	for i in range(-12, 13):
		var d1 := MeshInstance3D.new()
		var bm := BoxMesh.new()
		bm.size = Vector3(0.28, 0.04, 3.6)
		d1.mesh = bm
		d1.material_override = dash_mat
		d1.position = Vector3(0, 0.02, i * 8.0)
		city_root.add_child(d1)

	# Sidewalks & colorful realistic Indian buildings
	var palette := [
		Color(0.84, 0.74, 0.62),
		Color(0.80, 0.56, 0.44),
		Color(0.86, 0.84, 0.78),
		Color(0.56, 0.68, 0.78),
		Color(0.76, 0.82, 0.74),
	]
	var sw_mat := StandardMaterial3D.new()
	sw_mat.albedo_color = Color(0.45, 0.44, 0.41)
	sw_mat.roughness = 0.9

	var blocks := [
		Vector2(-32, -32), Vector2(32, -32),
		Vector2(-32, 32), Vector2(32, 32),
		Vector2(-32, 92), Vector2(32, 92),
	]
	for b_idx in range(blocks.size()):
		var bp: Vector2 = blocks[b_idx]
		var sw := MeshInstance3D.new()
		var sw_b := BoxMesh.new()
		sw_b.size = Vector3(44, 0.24, 44)
		sw.mesh = sw_b
		sw.material_override = sw_mat
		sw.position = Vector3(bp.x, 0.12, bp.y)
		city_root.add_child(sw)

		for k in range(2):
			var h: float = 14.0 + float((b_idx * 7 + k * 5) % 18)
			var w: float = 13.0 + float((b_idx + k) % 3) * 3.0
			var b := StaticBody3D.new()
			var m := MeshInstance3D.new()
			var bm := BoxMesh.new()
			bm.size = Vector3(w, h, 14.0)
			m.mesh = bm
			var bmat := StandardMaterial3D.new()
			bmat.albedo_color = palette[(b_idx + k) % palette.size()]
			bmat.roughness = 0.72
			bmat.metallic = 0.08
			m.material_override = bmat
			var c := CollisionShape3D.new()
			var cs := BoxShape3D.new()
			cs.size = bm.size
			c.shape = cs
			b.add_child(m)
			b.add_child(c)
			b.position = Vector3(bp.x + (k * 18.0 - 9.0), h * 0.5, bp.y)
			city_root.add_child(b)

func _spawn_vehicles() -> void:
	var specs: Array = [
		["res://models/cafe_racer.glb", "Café Racer GT", 32.0, true, 0.0, 1.05, Vector3(-3.2, 0.1, 16)],
		["res://models/auto_rickshaw.glb", "Auto Rickshaw", 20.0, false, 0.0, 1.0, Vector3(3.4, 0.1, 18)],
		["res://models/sedan_sport.glb", "Sport Sedan", 34.0, false, 0.0, 1.0, Vector3(-3.6, 0.1, 24)],
		["res://models/motorcycle.glb", "Sport Bike", 34.0, true, 0.0, 1.05, Vector3(3.6, 0.1, 26)],
		["res://models/taxi.glb", "City Taxi", 26.0, false, 0.0, 1.0, Vector3(8.5, 0.1, 12)],
		["res://models/scooter.glb", "City Scooter", 22.0, true, 0.0, 1.0, Vector3(-7.5, 0.1, 12)],
	]
	for s in specs:
		var v := BadmaashVehicle.new()
		v.position = s[6]
		vehicles_root.add_child(v)
		v.setup(String(s[0]), String(s[1]), float(s[2]), bool(s[3]), float(s[4]), float(s[5]))
		vehicles.append(v)

func _unhandled_input(event: InputEvent) -> void:
	if event is InputEventScreenTouch:
		var touch_ev: InputEventScreenTouch = event
		if touch_ev.pressed and touch_ev.position.x > get_viewport().get_visible_rect().size.x * 0.38 and _orbit_touch == -1:
			_orbit_touch = touch_ev.index
			_last_touch_pos = touch_ev.position
		elif not touch_ev.pressed and touch_ev.index == _orbit_touch:
			_orbit_touch = -1
	elif event is InputEventScreenDrag:
		var drag_ev: InputEventScreenDrag = event
		if drag_ev.index == _orbit_touch:
			var d: Vector2 = drag_ev.position - _last_touch_pos
			_last_touch_pos = drag_ev.position
			cam_yaw -= d.x * 0.0065
			cam_pitch = clampf(cam_pitch - d.y * 0.005, -1.05, -0.08)
	elif event is InputEventKey:
		var key_ev: InputEventKey = event
		if key_ev.pressed:
			if key_ev.keycode == KEY_F or key_ev.keycode == KEY_E:
				_toggle_vehicle()
			elif key_ev.keycode == KEY_SPACE:
				_jump_queued = true

func _toggle_vehicle() -> void:
	if active_vehicle:
		var exit_pos: Vector3 = active_vehicle.global_position + Vector3(-cos(active_vehicle.rotation.y) * 2.2, 0.4, sin(active_vehicle.rotation.y) * 2.2)
		player.global_position = exit_pos
		player.visible = true
		player.in_vehicle = false
		active_vehicle = null
		btn_vehicle.text = "RIDE"
		return

	var best: BadmaashVehicle = null
	var best_d: float = 5.2
	for v in vehicles:
		var d: float = player.global_position.distance_to(v.global_position)
		if d < best_d:
			best_d = d
			best = v
	if best:
		active_vehicle = best
		player.in_vehicle = true
		player.visible = false
		btn_vehicle.text = "EXIT"

func _physics_process(delta: float) -> void:
	var joy: Vector2 = joystick.output
	if active_vehicle:
		var throttle: float = 0.0
		if btn_gas.button_pressed or Input.is_key_pressed(KEY_W):
			throttle = 1.0
		elif btn_brake.button_pressed or Input.is_key_pressed(KEY_S):
			throttle = -1.0
		elif absf(joy.y) > 0.2:
			throttle = joy.y
		var steer: float = joy.x
		if Input.is_key_pressed(KEY_A): steer = -1.0
		elif Input.is_key_pressed(KEY_D): steer = 1.0
		active_vehicle.drive(delta, throttle, steer)
		cam_pivot.global_position = cam_pivot.global_position.lerp(active_vehicle.global_position + Vector3(0, 1.4, 0), minf(1.0, delta * 9.0))
		spring_arm.spring_length = lerp(spring_arm.spring_length, 6.2 if active_vehicle.is_bike else 8.4, minf(1.0, delta * 5.0))
		status_label.text = "%s\n%d KM/H" % [active_vehicle.vehicle_name, int(absf(active_vehicle.speed) * 3.6)]
	else:
		var inp: Vector2 = joy
		if Input.is_key_pressed(KEY_W): inp.y = 1.0
		if Input.is_key_pressed(KEY_S): inp.y = -1.0
		if Input.is_key_pressed(KEY_A): inp.x = -1.0
		if Input.is_key_pressed(KEY_D): inp.x = 1.0
		player.move_player(delta, inp, cam_yaw, _jump_queued)
		_jump_queued = false
		cam_pivot.global_position = cam_pivot.global_position.lerp(player.global_position + Vector3(0, 1.5, 0), minf(1.0, delta * 10.0))
		spring_arm.spring_length = lerp(spring_arm.spring_length, 6.2, minf(1.0, delta * 5.0))
		status_label.text = "₹2,500 • ON FOOT\nTap RIDE near a bike/car"

	cam_pivot.rotation = Vector3(cam_pitch, cam_yaw, 0.0)
