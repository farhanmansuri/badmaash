extends Node3D

@onready var city_root: Node3D = $CityRoot
@onready var vehicles_root: Node3D = $VehiclesRoot
@onready var player: BadmaashPlayer = $Player
@onready var cam_pivot: Node3D = $CameraPivot
@onready var spring_arm: SpringArm3D = $CameraPivot/SpringArm3D
@onready var joystick: TouchJoystick = $HUD/Joystick
@onready var status_label: Label = $HUD/StatusPanel/StatusLabel
@onready var btn_gas: Button = $HUD/ActionButtons/BtnGas
@onready var btn_brake: Button = $HUD/ActionButtons/BtnBrake
@onready var btn_jump: Button = $HUD/ActionButtons/BtnJump
@onready var btn_vehicle: Button = $HUD/ActionButtons/BtnVehicle

var vehicles: Array[BadmaashVehicle] = []
var active_vehicle: BadmaashVehicle = null
var cam_yaw: float = PI
var cam_pitch: float = -0.26
var _orbit_touch: int = -1
var _last_touch_pos: Vector2 = Vector2.ZERO
var _jump_queued: bool = false
var _player_orig_parent: Node = null

func _ready() -> void:
	_player_orig_parent = player.get_parent()
	_build_city()
	_spawn_vehicles()
	btn_jump.pressed.connect(func(): _jump_queued = true)
	btn_vehicle.pressed.connect(_toggle_vehicle)

func _create_facade_texture(base: Color, accent: Color, rows: int, cols: int) -> ImageTexture:
	var w: int = 256
	var h: int = 256
	var img: Image = Image.create(w, h, false, Image.FORMAT_RGBA8)
	img.fill(base)
	var cw: int = int(float(w) / float(cols))
	var ch: int = int(float(h) / float(rows))
	# Floor cornices
	for r in range(rows + 1):
		var ry: int = mini(h - 4, r * ch)
		img.fill_rect(Rect2i(0, ry, w, 4), accent)
	# Windows
	for r in range(rows):
		for c in range(cols):
			var wx: int = c * cw + int(float(cw) * 0.18)
			var wy: int = r * ch + int(float(ch) * 0.22)
			var ww: int = int(float(cw) * 0.64)
			var wh: int = int(float(ch) * 0.56)
			img.fill_rect(Rect2i(wx - 2, wy - 2, ww + 4, wh + 4), accent.darkened(0.45))
			img.fill_rect(Rect2i(wx, wy, ww, wh), Color(0.11, 0.17, 0.24))
			img.fill_rect(Rect2i(wx + 2, wy + 2, maxi(2, int(float(ww) * 0.35)), maxi(2, int(float(wh) * 0.45))), Color(0.32, 0.46, 0.62))
	return ImageTexture.create_from_image(img)

func _build_city() -> void:
	# Ground asphalt plane
	var ground := StaticBody3D.new()
	var g_mesh := MeshInstance3D.new()
	var g_box := BoxMesh.new()
	g_box.size = Vector3(260, 0.5, 260)
	g_mesh.mesh = g_box
	var asphalt := StandardMaterial3D.new()
	asphalt.albedo_color = Color(0.14, 0.145, 0.155)
	asphalt.roughness = 0.88
	g_mesh.material_override = asphalt
	var g_col := CollisionShape3D.new()
	var g_shape := BoxShape3D.new()
	g_shape.size = g_box.size
	g_col.shape = g_shape
	ground.add_child(g_mesh)
	ground.add_child(g_col)
	ground.position = Vector3(0, -0.25, 0)
	city_root.add_child(ground)

	# Yellow dashed center lane lines on N-S & E-W avenues
	var dash_mat := StandardMaterial3D.new()
	dash_mat.albedo_color = Color(0.95, 0.78, 0.24)
	dash_mat.roughness = 0.72
	for i in range(-14, 15):
		var d1 := MeshInstance3D.new()
		var bm := BoxMesh.new()
		bm.size = Vector3(0.28, 0.04, 3.6)
		d1.mesh = bm
		d1.material_override = dash_mat
		d1.position = Vector3(0, 0.02, float(i) * 8.0)
		city_root.add_child(d1)

		var d2 := MeshInstance3D.new()
		var bm2 := BoxMesh.new()
		bm2.size = Vector3(3.6, 0.04, 0.28)
		d2.mesh = bm2
		d2.material_override = dash_mat
		d2.position = Vector3(float(i) * 8.0, 0.02, 0)
		city_root.add_child(d2)

	# Procedural windowed Indian building facade materials
	var facade_mats: Array[StandardMaterial3D] = []
	var palettes: Array = [
		[Color(0.84, 0.74, 0.62), Color(0.58, 0.39, 0.25), 5, 4],
		[Color(0.79, 0.54, 0.43), Color(0.45, 0.25, 0.18), 4, 3],
		[Color(0.85, 0.82, 0.76), Color(0.48, 0.45, 0.40), 6, 4],
		[Color(0.64, 0.73, 0.81), Color(0.30, 0.40, 0.49), 7, 5],
		[Color(0.76, 0.82, 0.74), Color(0.36, 0.48, 0.38), 5, 4],
	]
	for p in palettes:
		var fm := StandardMaterial3D.new()
		fm.albedo_texture = _create_facade_texture(p[0], p[1], int(p[2]), int(p[3]))
		fm.roughness = 0.74
		fm.metallic = 0.08
		facade_mats.append(fm)

	var sw_mat := StandardMaterial3D.new()
	sw_mat.albedo_color = Color(0.42, 0.41, 0.39)
	sw_mat.roughness = 0.9

	var pole_mat := StandardMaterial3D.new()
	pole_mat.albedo_color = Color(0.18, 0.21, 0.25)
	pole_mat.metallic = 0.6
	pole_mat.roughness = 0.45

	var bulb_mat := StandardMaterial3D.new()
	bulb_mat.albedo_color = Color(1.0, 0.9, 0.65)
	bulb_mat.emission_enabled = true
	bulb_mat.emission = Color(1.0, 0.84, 0.5)
	bulb_mat.emission_energy_multiplier = 2.0

	var blocks: Array = [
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

		# Buildings with real windowed facade textures
		for k in range(2):
			var h: float = 14.0 + float((b_idx * 7 + k * 5) % 18)
			var w: float = 14.0 + float((b_idx + k) % 3) * 3.0
			var b := StaticBody3D.new()
			var m := MeshInstance3D.new()
			var bm := BoxMesh.new()
			bm.size = Vector3(w, h, 14.0)
			m.mesh = bm
			m.material_override = facade_mats[(b_idx + k) % facade_mats.size()]
			var c := CollisionShape3D.new()
			var cs := BoxShape3D.new()
			cs.size = bm.size
			c.shape = cs
			b.add_child(m)
			b.add_child(c)
			b.position = Vector3(bp.x + (float(k) * 18.0 - 9.0), h * 0.5, bp.y)
			city_root.add_child(b)

		# Corner street lamp
		var pole := MeshInstance3D.new()
		var pm := CylinderMesh.new()
		pm.top_radius = 0.08
		pm.bottom_radius = 0.12
		pm.height = 6.5
		pole.mesh = pm
		pole.material_override = pole_mat
		var lx: float = bp.x + (-18.0 if bp.x > 0.0 else 18.0)
		var lz: float = bp.y - 18.0
		pole.position = Vector3(lx, 3.25, lz)
		city_root.add_child(pole)

		var bulb := MeshInstance3D.new()
		var blm := BoxMesh.new()
		blm.size = Vector3(0.8, 0.2, 0.35)
		bulb.mesh = blm
		bulb.material_override = bulb_mat
		bulb.position = Vector3(lx, 6.5, lz)
		city_root.add_child(bulb)

	# Place street cow & realistic park accent
	if ResourceLoader.exists("res://models/animal_cow.glb"):
		var cow_scene := load("res://models/animal_cow.glb") as PackedScene
		if cow_scene:
			var cow := cow_scene.instantiate() as Node3D
			cow.position = Vector3(14, 0.24, 24)
			cow.rotation.y = -PI * 0.35
			cow.scale = Vector3.ONE * 1.4
			city_root.add_child(cow)

func _spawn_vehicles() -> void:
	# [path, name, maxSpeed, isBike, targetLength, rotY, fixMintPBR, pos]
	var specs: Array = [
		["res://models/cafe_racer.glb", "Café Racer GT", 32.0, true, 2.15, 0.0, false, Vector3(-3.2, 0.05, 16)],
		["res://models/auto_rickshaw.glb", "Auto Rickshaw", 20.0, false, 3.1, 0.0, true, Vector3(3.4, 0.05, 18)],
		["res://models/sedan_sport.glb", "Sport Sedan", 34.0, false, 4.4, 0.0, false, Vector3(-3.6, 0.05, 24)],
		["res://models/motorcycle.glb", "Sport Bike", 34.0, true, 2.25, 0.0, true, Vector3(3.6, 0.05, 26)],
		["res://models/taxi.glb", "City Taxi", 26.0, false, 4.3, 0.0, true, Vector3(9.5, 0.05, 12)],
		["res://models/scooter.glb", "City Scooter", 22.0, true, 2.05, 0.0, true, Vector3(-7.5, 0.05, 12)],
	]
	for s in specs:
		var v := BadmaashVehicle.new()
		v.position = s[7]
		vehicles_root.add_child(v)
		v.setup(String(s[0]), String(s[1]), float(s[2]), bool(s[3]), float(s[4]), float(s[5]), bool(s[6]))
		vehicles.append(v)

func _unhandled_input(event: InputEvent) -> void:
	if event is InputEventScreenTouch:
		var touch_ev: InputEventScreenTouch = event
		if touch_ev.pressed and touch_ev.position.x > get_viewport().get_visible_rect().size.x * 0.36 and _orbit_touch == -1:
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
		var exit_pos: Vector3 = active_vehicle.global_position + Vector3(-cos(active_vehicle.rotation.y) * 2.2, 0.2, sin(active_vehicle.rotation.y) * 2.2)
		if player.get_parent() != _player_orig_parent:
			player.reparent(_player_orig_parent)
		player.global_position = exit_pos
		player.rotation = Vector3(0, active_vehicle.rotation.y, 0)
		player.visible = true
		player.in_vehicle = false
		active_vehicle = null
		btn_vehicle.text = "RIDE"
		return

	var best: BadmaashVehicle = null
	var best_d: float = 5.4
	for v in vehicles:
		var d: float = player.global_position.distance_to(v.global_position)
		if d < best_d:
			best_d = d
			best = v
	if best:
		active_vehicle = best
		player.in_vehicle = true
		if best.is_bike and best.rider_mount:
			# Keep player visible seated on bike/scooter!
			player.reparent(best.rider_mount)
			player.position = Vector3.ZERO
			player.rotation = Vector3(0.28, 0.0, 0.0)
			player.visible = true
		else:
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
		cam_pivot.global_position = cam_pivot.global_position.lerp(active_vehicle.global_position + Vector3(0, 1.35, 0), minf(1.0, delta * 9.0))
		spring_arm.spring_length = lerp(spring_arm.spring_length, 5.8 if active_vehicle.is_bike else 8.2, minf(1.0, delta * 5.0))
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
		spring_arm.spring_length = lerp(spring_arm.spring_length, 5.8, minf(1.0, delta * 5.0))
		status_label.text = "₹2,500 • ON FOOT\nTap RIDE near bike/car"

	cam_pivot.rotation = Vector3(cam_pitch, cam_yaw, 0.0)
