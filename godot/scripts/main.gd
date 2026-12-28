extends Node3D

@onready var world_env: WorldEnvironment = $WorldEnvironment
@onready var sun_light: DirectionalLight3D = $SunLight
@onready var city_root: Node3D = $CityRoot
@onready var vehicles_root: Node3D = $VehiclesRoot
@onready var living_ai: LivingCityAI = $LivingAI
@onready var terrain_world: TerrainWorld = $TerrainWorld
@onready var player: BadmaashPlayer = $Player
@onready var cam_pivot: Node3D = $CameraPivot
@onready var spring_arm: SpringArm3D = $CameraPivot/SpringArm3D
@onready var cam_3d: Camera3D = $CameraPivot/SpringArm3D/Camera3D
@onready var joystick: TouchJoystick = $HUD/Joystick
@onready var status_label: Label = $HUD/StatusPanel/StatusLabel
@onready var brand_panel: PanelContainer = $HUD/BrandPanel
@onready var status_panel: PanelContainer = $HUD/StatusPanel
@onready var btn_gas: Button = $HUD/ActionButtons/BtnGas
@onready var btn_brake: Button = $HUD/ActionButtons/BtnBrake
@onready var btn_jump: Button = $HUD/ActionButtons/BtnJump
@onready var btn_vehicle: Button = $HUD/ActionButtons/BtnVehicle
@onready var btn_gfx: Button = $HUD/TopButtons/BtnGfx
@onready var btn_time: Button = $HUD/TopButtons/BtnTime
@onready var btn_cam: Button = $HUD/TopButtons/BtnCam

var vehicles: Array[BadmaashVehicle] = []
var active_vehicle: BadmaashVehicle = null
var cam_yaw: float = PI
var cam_pitch: float = -0.24
var _orbit_touch: int = -1
var _last_touch_pos: Vector2 = Vector2.ZERO
var _jump_queued: bool = false
var _player_orig_parent: Node = null

var _gfx_level: int = 1 # 0=LOW, 1=MED, 2=HIGH
var _time_mode: int = 0 # 0=DAY, 1=SUNSET, 2=NIGHT
var _lamp_bulbs: Array[StandardMaterial3D] = []
var _facade_mats: Array[StandardMaterial3D] = []
var _signal_timer: float = 0.0
var _sig_red: StandardMaterial3D = null
var _sig_amber: StandardMaterial3D = null
var _sig_green: StandardMaterial3D = null
var _max_npc_dist: float = 95.0

func _ready() -> void:
	_player_orig_parent = player.get_parent()
	_style_hud()
	_build_city()
	if terrain_world:
		terrain_world.setup()
	_spawn_vehicles()
	if living_ai:
		living_ai.setup()
	_apply_graphics_quality(_gfx_level)
	_apply_time_of_day(_time_mode)

	btn_jump.pressed.connect(func(): _jump_queued = true)
	btn_vehicle.pressed.connect(_toggle_vehicle)
	btn_gfx.pressed.connect(_cycle_graphics)
	btn_time.pressed.connect(_cycle_time)
	btn_cam.pressed.connect(_reset_camera)

func _make_glass_style(bg: Color, border: Color, radius: int = 12) -> StyleBoxFlat:
	var sb := StyleBoxFlat.new()
	sb.bg_color = bg
	sb.border_color = border
	sb.set_border_width_all(1)
	sb.set_corner_radius_all(radius)
	sb.content_margin_left = 12
	sb.content_margin_right = 12
	sb.content_margin_top = 8
	sb.content_margin_bottom = 8
	return sb

func _style_hud() -> void:
	brand_panel.add_theme_stylebox_override("panel", _make_glass_style(Color(0.05, 0.06, 0.09, 0.78), Color(0.88, 0.72, 0.30, 0.65), 12))
	status_panel.add_theme_stylebox_override("panel", _make_glass_style(Color(0.05, 0.06, 0.09, 0.78), Color(1.0, 1.0, 1.0, 0.16), 12))
	for b in [btn_gfx, btn_time, btn_cam]:
		b.add_theme_stylebox_override("normal", _make_glass_style(Color(0.08, 0.10, 0.14, 0.80), Color(1.0, 1.0, 1.0, 0.2), 10))
		b.add_theme_stylebox_override("pressed", _make_glass_style(Color(0.24, 0.20, 0.10, 0.90), Color(0.95, 0.76, 0.28, 0.8), 10))
	btn_gas.add_theme_stylebox_override("normal", _make_glass_style(Color(0.08, 0.32, 0.16, 0.85), Color(0.32, 0.88, 0.48, 0.7), 16))
	btn_brake.add_theme_stylebox_override("normal", _make_glass_style(Color(0.38, 0.10, 0.10, 0.85), Color(0.96, 0.32, 0.32, 0.7), 16))
	btn_jump.add_theme_stylebox_override("normal", _make_glass_style(Color(0.10, 0.18, 0.30, 0.85), Color(0.45, 0.72, 0.98, 0.65), 16))
	btn_vehicle.add_theme_stylebox_override("normal", _make_glass_style(Color(0.38, 0.28, 0.06, 0.88), Color(0.96, 0.78, 0.24, 0.85), 16))

func _cycle_graphics() -> void:
	_gfx_level = (_gfx_level + 1) % 3
	_apply_graphics_quality(_gfx_level)

func _apply_graphics_quality(level: int) -> void:
	var vp: Viewport = get_viewport()
	var sky_mat: ShaderMaterial = world_env.environment.sky.sky_material as ShaderMaterial
	if level == 0:
		vp.msaa_3d = Viewport.MSAA_DISABLED
		vp.scaling_3d_scale = 0.78
		sun_light.directional_shadow_mode = DirectionalLight3D.SHADOW_ORTHOGONAL
		sun_light.directional_shadow_max_distance = 62.0
		_max_npc_dist = 52.0
		if sky_mat:
			sky_mat.set_shader_parameter("cloud_steps", 4)
		if terrain_world:
			terrain_world.set_stream_radius(2)
		btn_gfx.text = "LOW"
	elif level == 1:
		vp.msaa_3d = Viewport.MSAA_2X
		vp.scaling_3d_scale = 0.90
		sun_light.directional_shadow_mode = DirectionalLight3D.SHADOW_PARALLEL_2_SPLITS
		sun_light.directional_shadow_max_distance = 105.0
		_max_npc_dist = 92.0
		if sky_mat:
			sky_mat.set_shader_parameter("cloud_steps", 8)
		if terrain_world:
			terrain_world.set_stream_radius(3)
		btn_gfx.text = "MED"
	else:
		vp.msaa_3d = Viewport.MSAA_4X
		vp.scaling_3d_scale = 1.0
		sun_light.directional_shadow_mode = DirectionalLight3D.SHADOW_PARALLEL_4_SPLITS
		sun_light.directional_shadow_max_distance = 145.0
		_max_npc_dist = 135.0
		if sky_mat:
			sky_mat.set_shader_parameter("cloud_steps", 12)
		if terrain_world:
			terrain_world.set_stream_radius(4)
		btn_gfx.text = "HIGH"

func _cycle_time() -> void:
	_time_mode = (_time_mode + 1) % 3
	_apply_time_of_day(_time_mode)

func _apply_time_of_day(mode: int) -> void:
	var env: Environment = world_env.environment
	var lights_on: bool = mode >= 1
	if mode == 0:
		# Natural golden-afternoon Indian sunlight (Rayleigh blue sky)
		sun_light.rotation_degrees = Vector3(-48.0, 38.0, 0.0)
		sun_light.light_color = Color(1.0, 0.95, 0.85)
		sun_light.light_energy = 1.95
		env.ambient_light_energy = 0.48
		env.tonemap_exposure = 1.0
		env.fog_light_color = Color(0.76, 0.74, 0.70)
		env.fog_density = 0.0024
		if terrain_world:
			terrain_world.set_water_sky_reflection(Color(0.52, 0.70, 0.90))
		btn_time.text = "DAY"
	elif mode == 1:
		# Cinematic warm sunset (Mie orange horizon scattering)
		sun_light.rotation_degrees = Vector3(-11.0, 72.0, 0.0)
		sun_light.light_color = Color(1.0, 0.60, 0.30)
		sun_light.light_energy = 1.55
		env.ambient_light_energy = 0.36
		env.tonemap_exposure = 0.98
		env.fog_light_color = Color(0.76, 0.46, 0.32)
		env.fog_density = 0.0034
		if terrain_world:
			terrain_world.set_water_sky_reflection(Color(0.88, 0.50, 0.32))
		btn_time.text = "DUSK"
	else:
		# Moody cool night with stars, warm sodium lamps & window glow
		sun_light.rotation_degrees = Vector3(-45.0, -40.0, 0.0)
		sun_light.light_color = Color(0.45, 0.58, 0.88)
		sun_light.light_energy = 0.38
		env.ambient_light_energy = 0.22
		env.tonemap_exposure = 1.08
		env.fog_light_color = Color(0.06, 0.08, 0.13)
		env.fog_density = 0.0044
		if terrain_world:
			terrain_world.set_water_sky_reflection(Color(0.08, 0.13, 0.24))
		btn_time.text = "NITE"

	for bm in _lamp_bulbs:
		bm.emission_energy_multiplier = 4.2 if mode == 2 else (2.4 if mode == 1 else 0.4)
	for fm in _facade_mats:
		fm.emission_energy_multiplier = 1.35 if mode == 2 else (0.55 if mode == 1 else 0.15)
	if active_vehicle:
		active_vehicle.set_headlights_on(lights_on)

func _reset_camera() -> void:
	if active_vehicle:
		cam_yaw = active_vehicle.rotation.y + PI
	else:
		cam_yaw = player.rotation.y + PI
	cam_pitch = -0.24

func _build_city() -> void:
	# 1. PBR Asphalt Road Surface (normal + roughness + aggregate + micro-cracks)
	var ground := StaticBody3D.new()
	var g_mesh := MeshInstance3D.new()
	var g_box := BoxMesh.new()
	g_box.size = Vector3(280, 0.5, 280)
	g_mesh.mesh = g_box
	g_mesh.material_override = PBRTextures.make_asphalt_material()
	var g_col := CollisionShape3D.new()
	var g_shape := BoxShape3D.new()
	g_shape.size = g_box.size
	g_col.shape = g_shape
	ground.add_child(g_mesh)
	ground.add_child(g_col)
	ground.position = Vector3(0, -0.25, 0)
	city_root.add_child(ground)

	# 2. Road Markings (yellow center dashed lines + white zebra crosswalks)
	var dash_mat := StandardMaterial3D.new()
	dash_mat.albedo_color = Color(0.88, 0.72, 0.22)
	dash_mat.roughness = 0.78
	var white_mat := StandardMaterial3D.new()
	white_mat.albedo_color = Color(0.84, 0.84, 0.82)
	white_mat.roughness = 0.80

	for i in range(-15, 16):
		if absi(i) <= 1:
			continue
		var d1 := MeshInstance3D.new()
		var bm := BoxMesh.new()
		bm.size = Vector3(0.24, 0.03, 3.4)
		d1.mesh = bm
		d1.material_override = dash_mat
		d1.position = Vector3(0, 0.015, float(i) * 8.0)
		city_root.add_child(d1)

		var d2 := MeshInstance3D.new()
		var bm2 := BoxMesh.new()
		bm2.size = Vector3(3.4, 0.03, 0.24)
		d2.mesh = bm2
		d2.material_override = dash_mat
		d2.position = Vector3(float(i) * 8.0, 0.015, 0)
		city_root.add_child(d2)

	# Zebra crosswalks around central intersection
	for side in [-1, 1]:
		for k in range(-4, 5):
			var z1 := MeshInstance3D.new()
			var zb := BoxMesh.new()
			zb.size = Vector3(0.62, 0.03, 2.8)
			z1.mesh = zb
			z1.material_override = white_mat
			z1.position = Vector3(float(k) * 1.45, 0.016, float(side) * 10.5)
			city_root.add_child(z1)

			var z2 := MeshInstance3D.new()
			var zb2 := BoxMesh.new()
			zb2.size = Vector3(2.8, 0.03, 0.62)
			z2.mesh = zb2
			z2.material_override = white_mat
			z2.position = Vector3(float(side) * 10.5, 0.016, float(k) * 1.45)
			city_root.add_child(z2)

	# 3. PBR Sidewalks, Curbs & Facade Materials
	var sw_mat: StandardMaterial3D = PBRTextures.make_sidewalk_material()
	var curb_mat: StandardMaterial3D = PBRTextures.make_curb_material()
	var roof_mat := StandardMaterial3D.new()
	roof_mat.albedo_color = Color(0.24, 0.24, 0.25)
	roof_mat.roughness = 0.92

	var palettes: Array = [
		[Color(0.76, 0.67, 0.56), Color(0.50, 0.36, 0.25), 6, 4, 101],
		[Color(0.71, 0.49, 0.40), Color(0.42, 0.25, 0.18), 5, 3, 202],
		[Color(0.76, 0.74, 0.70), Color(0.44, 0.42, 0.38), 7, 5, 303],
		[Color(0.56, 0.64, 0.71), Color(0.28, 0.35, 0.43), 8, 5, 404],
		[Color(0.68, 0.72, 0.66), Color(0.36, 0.44, 0.36), 5, 4, 505],
	]
	for p in palettes:
		_facade_mats.append(PBRTextures.make_facade_material(p[0], p[1], int(p[2]), int(p[3]), int(p[4])))

	var bulb_mat := StandardMaterial3D.new()
	bulb_mat.albedo_color = Color(1.0, 0.92, 0.72)
	bulb_mat.emission_enabled = true
	bulb_mat.emission = Color(1.0, 0.85, 0.52)
	bulb_mat.emission_energy_multiplier = 0.4
	_lamp_bulbs.append(bulb_mat)

	var lamp_scene: PackedScene = load("res://models/street_lamp.glb") as PackedScene if ResourceLoader.exists("res://models/street_lamp.glb") else null
	var tree_scene: PackedScene = load("res://models/tree.glb") as PackedScene if ResourceLoader.exists("res://models/tree.glb") else null
	var apt_scene: PackedScene = load("res://models/apartment.glb") as PackedScene if ResourceLoader.exists("res://models/apartment.glb") else null
	var off_scene: PackedScene = load("res://models/office.glb") as PackedScene if ResourceLoader.exists("res://models/office.glb") else null
	var ft_scene: PackedScene = load("res://models/food_truck.glb") as PackedScene if ResourceLoader.exists("res://models/food_truck.glb") else null

	var blocks: Array = [
		Vector2(-32, -32), Vector2(32, -32),
		Vector2(-32, 32), Vector2(32, 32),
		Vector2(-32, 90), Vector2(32, 90),
	]
	for b_idx in range(blocks.size()):
		var bp: Vector2 = blocks[b_idx]
		# Sidewalk slab
		var sw := StaticBody3D.new()
		var sw_mi := MeshInstance3D.new()
		var sw_b := BoxMesh.new()
		sw_b.size = Vector3(42, 0.24, 42)
		sw_mi.mesh = sw_b
		sw_mi.material_override = sw_mat
		var sw_col := CollisionShape3D.new()
		var sw_cs := BoxShape3D.new()
		sw_cs.size = sw_b.size
		sw_col.shape = sw_cs
		sw.add_child(sw_mi)
		sw.add_child(sw_col)
		sw.position = Vector3(bp.x, 0.12, bp.y)
		city_root.add_child(sw)

		# Yellow/black Indian roadside curb border facing main avenues
		var curb := MeshInstance3D.new()
		var cb := BoxMesh.new()
		cb.size = Vector3(0.35, 0.26, 42.2)
		curb.mesh = cb
		curb.material_override = curb_mat
		curb.position = Vector3(bp.x + (-21.0 if bp.x > 0.0 else 21.0), 0.13, bp.y)
		city_root.add_child(curb)

		# Mix real GLB apartment/office buildings with PBR windowed towers
		if b_idx == 0 and apt_scene:
			_place_glb_building(apt_scene, Vector3(bp.x, 0.24, bp.y), 20.0, 0.0)
		elif b_idx == 1 and off_scene:
			_place_glb_building(off_scene, Vector3(bp.x, 0.24, bp.y), 24.0, PI * 0.5)
		else:
			for k in range(2):
				var h: float = 15.0 + float((b_idx * 9 + k * 7) % 20)
				var w: float = 15.0 + float((b_idx + k) % 3) * 2.5
				var b := StaticBody3D.new()
				var m := MeshInstance3D.new()
				var bm := BoxMesh.new()
				bm.size = Vector3(w, h, 15.5)
				m.mesh = bm
				m.material_override = _facade_mats[(b_idx + k) % _facade_mats.size()]
				var c := CollisionShape3D.new()
				var cs := BoxShape3D.new()
				cs.size = bm.size
				c.shape = cs
				b.add_child(m)
				b.add_child(c)
				# Rooftop parapet & AC/water-tank silhouette detail
				var roof_cap := MeshInstance3D.new()
				var rbm := BoxMesh.new()
				rbm.size = Vector3(w + 0.5, 0.65, 16.0)
				roof_cap.mesh = rbm
				roof_cap.material_override = roof_mat
				roof_cap.position = Vector3(0, h * 0.5 + 0.3, 0)
				b.add_child(roof_cap)
				var ac := MeshInstance3D.new()
				var acm := BoxMesh.new()
				acm.size = Vector3(2.8, 1.8, 2.2)
				ac.mesh = acm
				ac.material_override = roof_mat
				ac.position = Vector3(float(k) * 3.0 - 1.5, h * 0.5 + 1.4, -2.0)
				b.add_child(ac)

				b.position = Vector3(bp.x + (float(k) * 19.0 - 9.5), h * 0.5 + 0.24, bp.y)
				city_root.add_child(b)

		# Real GLB street lamp on intersection corner
		var lx: float = bp.x + (-18.5 if bp.x > 0.0 else 18.5)
		var lz: float = bp.y + (-18.5 if bp.y > 0.0 else 18.5)
		if lamp_scene:
			var l_inst: Node3D = lamp_scene.instantiate() as Node3D
			PBRUtils.normalize_by_height(l_inst, 6.8, 0.24)
			PBRUtils.fix_mint_materials(l_inst, false, false)
			l_inst.position.x += lx
			l_inst.position.z += lz
			city_root.add_child(l_inst)
		var bulb := MeshInstance3D.new()
		var blm := BoxMesh.new()
		blm.size = Vector3(0.7, 0.18, 0.35)
		bulb.mesh = blm
		bulb.material_override = bulb_mat
		bulb.position = Vector3(lx, 6.75, lz)
		city_root.add_child(bulb)

		# Real GLB trees lining sidewalks
		if tree_scene:
			for t_off in [-12.0, 12.0]:
				var t_inst: Node3D = tree_scene.instantiate() as Node3D
				PBRUtils.normalize_by_height(t_inst, 7.2 + float((b_idx + int(t_off)) % 2), 0.24)
				PBRUtils.fix_mint_materials(t_inst, false, true)
				t_inst.position.x += lx
				t_inst.position.z += bp.y + t_off
				t_inst.rotation.y = float(b_idx) * 1.1 + t_off
				city_root.add_child(t_inst)

	# Street food truck on commercial corner
	if ft_scene:
		var ft := StaticBody3D.new()
		var ft_inst: Node3D = ft_scene.instantiate() as Node3D
		PBRUtils.normalize_by_length(ft_inst, 5.2, 0.0)
		PBRUtils.fix_mint_materials(ft_inst, true, false)
		ft.add_child(ft_inst)
		PBRUtils.attach_contact_shadow(ft, 2.8, 5.6, 0.03)
		ft.position = Vector3(15.5, 0.24, -18.0)
		ft.rotation.y = PI * 0.5
		city_root.add_child(ft)

	# Animated Traffic Signal at main intersection
	_build_traffic_signal(Vector3(11.6, 0.24, 11.6))

func _place_glb_building(scene: PackedScene, pos: Vector3, target_h: float, rot_y: float) -> void:
	var holder := StaticBody3D.new()
	var inst: Node3D = scene.instantiate() as Node3D
	inst.rotation.y = rot_y
	holder.add_child(inst)
	var bb: AABB = PBRUtils.normalize_by_height(inst, target_h, 0.0)
	PBRUtils.fix_mint_materials(inst, false, false)
	var col := CollisionShape3D.new()
	var cs := BoxShape3D.new()
	var s: float = target_h / maxf(0.1, bb.size.y)
	cs.size = Vector3(maxf(4.0, bb.size.x * s * 0.85), target_h, maxf(4.0, bb.size.z * s * 0.85))
	col.shape = cs
	col.position = Vector3(0.0, target_h * 0.5, 0.0)
	holder.add_child(col)
	holder.position = pos
	city_root.add_child(holder)

func _build_traffic_signal(pos: Vector3) -> void:
	var pole := MeshInstance3D.new()
	var pm := CylinderMesh.new()
	pm.top_radius = 0.07
	pm.bottom_radius = 0.1
	pm.height = 5.6
	pole.mesh = pm
	var pmat := StandardMaterial3D.new()
	pmat.albedo_color = Color(0.16, 0.18, 0.22)
	pmat.metallic = 0.65
	pmat.roughness = 0.42
	pole.material_override = pmat
	pole.position = pos + Vector3(0, 2.8, 0)
	city_root.add_child(pole)

	var head := MeshInstance3D.new()
	var hbm := BoxMesh.new()
	hbm.size = Vector3(0.45, 1.25, 0.35)
	head.mesh = hbm
	head.material_override = pmat
	head.position = pos + Vector3(0, 5.2, 0)
	city_root.add_child(head)

	_sig_red = StandardMaterial3D.new()
	_sig_red.albedo_color = Color(1.0, 0.15, 0.12)
	_sig_red.emission_enabled = true
	_sig_red.emission = Color(1.0, 0.15, 0.12)
	_sig_amber = StandardMaterial3D.new()
	_sig_amber.albedo_color = Color(1.0, 0.72, 0.12)
	_sig_amber.emission_enabled = true
	_sig_amber.emission = Color(1.0, 0.72, 0.12)
	_sig_green = StandardMaterial3D.new()
	_sig_green.albedo_color = Color(0.15, 0.95, 0.35)
	_sig_green.emission_enabled = true
	_sig_green.emission = Color(0.15, 0.95, 0.35)

	var lens_mats: Array[StandardMaterial3D] = [_sig_red, _sig_amber, _sig_green]
	for i in range(3):
		var lm := MeshInstance3D.new()
		var sp := SphereMesh.new()
		sp.radius = 0.14
		sp.height = 0.28
		lm.mesh = sp
		lm.material_override = lens_mats[i]
		lm.position = pos + Vector3(0, 5.58 - float(i) * 0.38, -0.18)
		city_root.add_child(lm)

func _spawn_vehicles() -> void:
	# [path, name, maxSpeed, isBike, targetLength, rotY, fixMintPBR, pos]
	var specs: Array = [
		["res://models/cafe_racer.glb", "Café Racer GT", 34.0, true, 2.15, 0.0, false, Vector3(-3.2, 0.05, 16)],
		["res://models/auto_rickshaw.glb", "Auto Rickshaw", 20.0, false, 3.1, 0.0, true, Vector3(3.4, 0.05, 18)],
		["res://models/sedan_sport.glb", "Sport Sedan", 36.0, false, 4.45, 0.0, false, Vector3(-3.6, 0.05, 24)],
		["res://models/suv.glb", "City SUV", 30.0, false, 4.75, 0.0, false, Vector3(3.6, 0.05, 32)],
		["res://models/motorcycle.glb", "Sport Bike", 35.0, true, 2.25, 0.0, true, Vector3(3.6, 0.05, 25)],
		["res://models/taxi.glb", "City Taxi", 27.0, false, 4.3, 0.0, true, Vector3(8.5, 0.05, 14)],
		["res://models/scooter.glb", "City Scooter", 23.0, true, 2.05, 0.0, true, Vector3(-7.5, 0.05, 14)],
		["res://models/indian_bus.glb", "City Bus", 22.0, false, 9.2, 0.0, true, Vector3(-4.2, 0.05, 44)],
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
			cam_pitch = clampf(cam_pitch - d.y * 0.005, -1.02, -0.06)
	elif event is InputEventKey:
		var key_ev: InputEventKey = event
		if key_ev.pressed:
			if key_ev.keycode == KEY_F or key_ev.keycode == KEY_E:
				_toggle_vehicle()
			elif key_ev.keycode == KEY_SPACE:
				_jump_queued = true
			elif key_ev.keycode == KEY_G:
				_cycle_graphics()
			elif key_ev.keycode == KEY_T:
				_cycle_time()
			elif key_ev.keycode == KEY_C:
				_reset_camera()

func _toggle_vehicle() -> void:
	if active_vehicle:
		active_vehicle.set_headlights_on(false)
		var exit_pos: Vector3 = active_vehicle.global_position + Vector3(-cos(active_vehicle.rotation.y) * 2.3, 0.2, sin(active_vehicle.rotation.y) * 2.3)
		if player.get_parent() != _player_orig_parent:
			player.reparent(_player_orig_parent)
		player.global_position = exit_pos
		player.rotation = Vector3(0, active_vehicle.rotation.y, 0)
		player.visible = true
		player.in_vehicle = false
		player.set_riding_pose(false)
		active_vehicle = null
		btn_vehicle.text = "RIDE"
		return

	var best: BadmaashVehicle = null
	var best_d: float = 5.8
	for v in vehicles:
		var d: float = player.global_position.distance_to(v.global_position)
		if d < best_d:
			best_d = d
			best = v
	if best:
		active_vehicle = best
		player.in_vehicle = true
		best.set_headlights_on(_time_mode >= 1)
		if best.is_bike and best.rider_mount:
			player.reparent(best.rider_mount)
			player.position = Vector3.ZERO
			player.rotation = Vector3.ZERO
			player.visible = true
			player.set_riding_pose(true)
		else:
			player.visible = false
		btn_vehicle.text = "EXIT"

func _physics_process(delta: float) -> void:
	_signal_timer = fmod(_signal_timer + delta, 12.0)
	if _sig_red and _sig_amber and _sig_green:
		_sig_red.emission_energy_multiplier = 4.0 if _signal_timer < 5.0 else 0.1
		_sig_amber.emission_energy_multiplier = 4.0 if (_signal_timer >= 5.0 and _signal_timer < 6.5) else 0.1
		_sig_green.emission_energy_multiplier = 4.0 if _signal_timer >= 6.5 else 0.1

	var joy: Vector2 = joystick.output
	var focus_pos: Vector3 = player.global_position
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
		focus_pos = active_vehicle.global_position
		var spd_ratio: float = clampf(absf(active_vehicle.speed) / maxf(1.0, active_vehicle.max_speed), 0.0, 1.0)
		cam_pivot.global_position = cam_pivot.global_position.lerp(focus_pos + Vector3(0, 1.45, 0), minf(1.0, delta * 9.0))
		spring_arm.spring_length = lerp(spring_arm.spring_length, (5.6 if active_vehicle.is_bike else 8.4) + spd_ratio * 1.4, minf(1.0, delta * 5.0))
		cam_3d.fov = lerp(cam_3d.fov, 60.0 + spd_ratio * 12.0, minf(1.0, delta * 5.0))
		status_label.text = "%s\n%d KM/H • %s" % [active_vehicle.vehicle_name, int(absf(active_vehicle.speed) * 3.6), btn_gfx.text]
	else:
		var inp: Vector2 = joy
		if Input.is_key_pressed(KEY_W): inp.y = 1.0
		if Input.is_key_pressed(KEY_S): inp.y = -1.0
		if Input.is_key_pressed(KEY_A): inp.x = -1.0
		if Input.is_key_pressed(KEY_D): inp.x = 1.0
		player.move_player(delta, inp, cam_yaw, _jump_queued)
		_jump_queued = false
		focus_pos = player.global_position
		cam_pivot.global_position = cam_pivot.global_position.lerp(focus_pos + Vector3(0, 1.52, 0), minf(1.0, delta * 10.0))
		spring_arm.spring_length = lerp(spring_arm.spring_length, 5.4, minf(1.0, delta * 5.0))
		cam_3d.fov = lerp(cam_3d.fov, 60.0, minf(1.0, delta * 5.0))
		status_label.text = "₹2,500 • ON FOOT\nTap RIDE near vehicle"

	if living_ai:
		living_ai.update_ai(delta, focus_pos, _max_npc_dist)

	if terrain_world:
		terrain_world.update_streaming(focus_pos)
		if active_vehicle:
			status_label.text = "%s\n%d KM/H • %s • %dC" % [active_vehicle.vehicle_name, int(absf(active_vehicle.speed) * 3.6), btn_gfx.text, terrain_world.active_chunk_count]

	cam_pivot.rotation = Vector3(cam_pitch, cam_yaw, 0.0)
