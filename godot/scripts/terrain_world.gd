extends Node3D
class_name TerrainWorld

## Open-world terrain & streaming engine:
## 1. Perlin Noise heightmap (flat city core + rolling outer hills + lake basin)
## 2. Chunk Streaming (64m x 64m dynamic chunks loaded/unloaded by player position)
## 3. RGBA Splat Mapping (Grass / Dirt / Rock / Sand control map per chunk)
## 4. Poisson Disk Scatter (non-overlapping trees & GPU wind-swayed grass tufts)
## 5. Spline Road (Curve3D scenic curved road hugging the terrain)
## 6. Animated Water Lake (water.gdshader)

const CHUNK_SIZE: float = 64.0
const CHUNK_RES: int = 16
const CITY_FLAT_RADIUS: float = 118.0
const CITY_BLEND_WIDTH: float = 42.0
const LAKE_CENTER: Vector2 = Vector2(212.0, 24.0)
const LAKE_RADIUS: float = 68.0
const WATER_LEVEL: float = -1.6

var stream_radius: int = 3 # 2=LOW, 3=MED, 4=HIGH
var active_chunk_count: int = 0

var _noise: FastNoiseLite
var _noise_detail: FastNoiseLite
var _splat_shader: Shader
var _wind_shader: Shader
var _water_mat: ShaderMaterial
var _tree_scene: PackedScene
var _grass_mesh: ArrayMesh
var _grass_mat: ShaderMaterial
var _chunks: Dictionary = {} # Vector2i -> Node3D
var _last_player_chunk: Vector2i = Vector2i(9999, 9999)
var _rng: RandomNumberGenerator = RandomNumberGenerator.new()

func setup() -> void:
	_noise = FastNoiseLite.new()
	_noise.noise_type = FastNoiseLite.TYPE_PERLIN
	_noise.seed = 4207
	_noise.frequency = 0.0085
	_noise.fractal_type = FastNoiseLite.FRACTAL_FBM
	_noise.fractal_octaves = 4
	_noise.fractal_gain = 0.48

	_noise_detail = FastNoiseLite.new()
	_noise_detail.noise_type = FastNoiseLite.TYPE_PERLIN
	_noise_detail.seed = 9001
	_noise_detail.frequency = 0.032

	_splat_shader = load("res://shaders/terrain_splat.gdshader") as Shader
	_wind_shader = load("res://shaders/wind_foliage.gdshader") as Shader
	if ResourceLoader.exists("res://models/tree.glb"):
		_tree_scene = load("res://models/tree.glb") as PackedScene

	_grass_mesh = _build_grass_tuft_mesh()
	_grass_mat = ShaderMaterial.new()
	_grass_mat.shader = _wind_shader
	_grass_mat.set_shader_parameter("albedo_tint", Color(0.24, 0.39, 0.14))
	_grass_mat.set_shader_parameter("wind_strength", 0.22)
	_grass_mat.set_shader_parameter("wind_speed", 1.9)
	_grass_mat.set_shader_parameter("sway_height_start", 0.08)

	_build_water_lake()
	_build_spline_highway()
	update_streaming(Vector3.ZERO)

func set_stream_radius(r: int) -> void:
	stream_radius = clampi(r, 2, 4)
	_last_player_chunk = Vector2i(9999, 9999)

func get_height_at(wx: float, wz: float) -> float:
	var dist_city: float = maxf(absf(wx), absf(wz))
	var blend: float = smoothstep(CITY_FLAT_RADIUS, CITY_FLAT_RADIUS + CITY_BLEND_WIDTH, dist_city)
	var h: float = 0.0
	if blend > 0.001:
		var n1: float = _noise.get_noise_2d(wx, wz)
		var n2: float = _noise_detail.get_noise_2d(wx, wz)
		var hill: float = (n1 * 18.0 + n2 * 3.2) + 4.5
		h = hill * blend

	# Carve smooth scenic eastern lake basin
	var d_lake: float = Vector2(wx, wz).distance_to(LAKE_CENTER)
	if d_lake < LAKE_RADIUS + 24.0:
		var basin: float = smoothstep(LAKE_RADIUS + 24.0, LAKE_RADIUS - 18.0, d_lake)
		h = lerp(h, WATER_LEVEL - 4.8, basin)

	return h

func _is_city_core(wx: float, wz: float) -> bool:
	return absf(wx) < 138.0 and absf(wz) < 138.0

func update_streaming(player_pos: Vector3) -> void:
	var pc := Vector2i(int(floor(player_pos.x / CHUNK_SIZE)), int(floor(player_pos.z / CHUNK_SIZE)))
	if pc == _last_player_chunk:
		return
	_last_player_chunk = pc

	var keep: Dictionary = {}
	for dz in range(-stream_radius, stream_radius + 1):
		for dx in range(-stream_radius, stream_radius + 1):
			var key := Vector2i(pc.x + dx, pc.y + dz)
			keep[key] = true
			if not _chunks.has(key):
				# Skip chunks fully buried inside the flat paved city core
				var cx: float = (float(key.x) + 0.5) * CHUNK_SIZE
				var cz: float = (float(key.y) + 0.5) * CHUNK_SIZE
				if absf(cx) < 108.0 and absf(cz) < 108.0:
					continue
				var node: Node3D = _build_chunk(key)
				add_child(node)
				_chunks[key] = node

	var to_remove: Array[Vector2i] = []
	for k in _chunks.keys():
		var key: Vector2i = k
		if not keep.has(key):
			to_remove.append(key)
	for key in to_remove:
		var n: Node3D = _chunks[key]
		n.queue_free()
		_chunks.erase(key)
	active_chunk_count = _chunks.size()

func _build_chunk(key: Vector2i) -> Node3D:
	var root := Node3D.new()
	var origin_x: float = float(key.x) * CHUNK_SIZE
	var origin_z: float = float(key.y) * CHUNK_SIZE
	root.position = Vector3(origin_x, 0.0, origin_z)

	var step: float = CHUNK_SIZE / float(CHUNK_RES)
	var st := SurfaceTool.new()
	st.begin(Mesh.PRIMITIVE_TRIANGLES)

	# Build terrain grid with Perlin heights
	var heights: PackedFloat32Array = PackedFloat32Array()
	heights.resize((CHUNK_RES + 1) * (CHUNK_RES + 1))
	for gz in range(CHUNK_RES + 1):
		for gx in range(CHUNK_RES + 1):
			heights[gz * (CHUNK_RES + 1) + gx] = get_height_at(origin_x + float(gx) * step, origin_z + float(gz) * step)

	for gz in range(CHUNK_RES):
		for gx in range(CHUNK_RES):
			var i00: int = gz * (CHUNK_RES + 1) + gx
			var i10: int = i00 + 1
			var i01: int = i00 + (CHUNK_RES + 1)
			var i11: int = i01 + 1

			var v00 := Vector3(float(gx) * step, heights[i00], float(gz) * step)
			var v10 := Vector3(float(gx + 1) * step, heights[i10], float(gz) * step)
			var v01 := Vector3(float(gx) * step, heights[i01], float(gz + 1) * step)
			var v11 := Vector3(float(gx + 1) * step, heights[i11], float(gz + 1) * step)

			var uv00 := Vector2(float(gx) / float(CHUNK_RES), float(gz) / float(CHUNK_RES))
			var uv10 := Vector2(float(gx + 1) / float(CHUNK_RES), float(gz) / float(CHUNK_RES))
			var uv01 := Vector2(float(gx) / float(CHUNK_RES), float(gz + 1) / float(CHUNK_RES))
			var uv11 := Vector2(float(gx + 1) / float(CHUNK_RES), float(gz + 1) / float(CHUNK_RES))

			st.set_uv(uv00); st.add_vertex(v00)
			st.set_uv(uv10); st.add_vertex(v10)
			st.set_uv(uv11); st.add_vertex(v11)

			st.set_uv(uv00); st.add_vertex(v00)
			st.set_uv(uv11); st.add_vertex(v11)
			st.set_uv(uv01); st.add_vertex(v01)

	st.generate_normals()
	var arr_mesh: ArrayMesh = st.commit()

	# Build RGBA Splat Map (R=grass, G=dirt, B=rock, A=sand)
	var sm_img: Image = Image.create(CHUNK_RES + 1, CHUNK_RES + 1, false, Image.FORMAT_RGBA8)
	for gz in range(CHUNK_RES + 1):
		for gx in range(CHUNK_RES + 1):
			var wx: float = origin_x + float(gx) * step
			var wz: float = origin_z + float(gz) * step
			var h: float = heights[gz * (CHUNK_RES + 1) + gx]
			var h_dx: float = get_height_at(wx + 2.0, wz) - get_height_at(wx - 2.0, wz)
			var h_dz: float = get_height_at(wx, wz + 2.0) - get_height_at(wx, wz - 2.0)
			var slope: float = sqrt(h_dx * h_dx + h_dz * h_dz) * 0.25

			var r_grass: float = clampf(1.0 - slope * 2.1, 0.0, 1.0)
			var g_dirt: float = clampf(_noise_detail.get_noise_2d(wx * 1.4, wz * 1.4) + 0.3, 0.0, 1.0) * 0.55
			var b_rock: float = smoothstep(0.32, 0.72, slope) + smoothstep(10.0, 18.0, h) * 0.65
			var a_sand: float = smoothstep(WATER_LEVEL + 2.4, WATER_LEVEL + 0.1, h)
			sm_img.set_pixel(gx, gz, Color(r_grass, g_dirt, b_rock, a_sand))

	var sm_tex: ImageTexture = ImageTexture.create_from_image(sm_img)
	var mat := ShaderMaterial.new()
	mat.shader = _splat_shader
	mat.set_shader_parameter("splat_map", sm_tex)

	var mi := MeshInstance3D.new()
	mi.mesh = arr_mesh
	mi.material_override = mat
	mi.cast_shadow = GeometryInstance3D.SHADOW_CASTING_SETTING_OFF
	root.add_child(mi)

	# Terrain collider for driving / IK rays
	var body := StaticBody3D.new()
	var col := CollisionShape3D.new()
	col.shape = arr_mesh.create_trimesh_shape()
	body.add_child(col)
	root.add_child(body)

	# Poisson Disk Scatter for trees & wind-swayed grass tufts
	_populate_poisson_foliage(root, key, origin_x, origin_z)
	return root

func _poisson_sample(seed_val: int, size: float, min_dist: float, max_points: int) -> Array[Vector2]:
	_rng.seed = seed_val
	var pts: Array[Vector2] = []
	var attempts: int = max_points * 8
	var min_sq: float = min_dist * min_dist
	for _i in range(attempts):
		if pts.size() >= max_points:
			break
		var cand := Vector2(_rng.randf_range(3.0, size - 3.0), _rng.randf_range(3.0, size - 3.0))
		var ok: bool = true
		for p in pts:
			if cand.distance_squared_to(p) < min_sq:
				ok = false
				break
		if ok:
			pts.append(cand)
	return pts

func _populate_poisson_foliage(chunk_root: Node3D, key: Vector2i, ox: float, oz: float) -> void:
	var chunk_seed: int = (key.x * 73856093) ^ (key.y * 19349663) ^ 1337
	# 1. Trees via Poisson disk sampling (min 14m spacing)
	if _tree_scene:
		var tree_pts: Array[Vector2] = _poisson_sample(chunk_seed, CHUNK_SIZE, 14.0, 7)
		for p in tree_pts:
			var wx: float = ox + p.x
			var wz: float = oz + p.y
			if _is_city_core(wx, wz):
				continue
			var hy: float = get_height_at(wx, wz)
			if hy < WATER_LEVEL + 1.2:
				continue
			var t_inst: Node3D = _tree_scene.instantiate() as Node3D
			PBRUtils.normalize_by_height(t_inst, 6.8 + _rng.randf_range(0.0, 3.2), hy - 0.15)
			PBRUtils.fix_mint_materials(t_inst, false, true)
			t_inst.position.x = p.x
			t_inst.position.z = p.y
			t_inst.rotation.y = _rng.randf_range(0.0, TAU)
			chunk_root.add_child(t_inst)

	# 2. Instanced wind-animated grass tufts (MultiMeshInstance3D = 1 draw call per chunk!)
	var grass_pts: Array[Vector2] = _poisson_sample(chunk_seed + 99, CHUNK_SIZE, 4.2, 42)
	var valid: Array[Transform3D] = []
	for p in grass_pts:
		var wx: float = ox + p.x
		var wz: float = oz + p.y
		if _is_city_core(wx, wz):
			continue
		var hy: float = get_height_at(wx, wz)
		if hy < WATER_LEVEL + 0.8:
			continue
		var xf := Transform3D(Basis.IDENTITY.rotated(Vector3.UP, _rng.randf_range(0.0, TAU)).scaled(Vector3.ONE * _rng.randf_range(0.8, 1.45)), Vector3(p.x, hy, p.y))
		valid.append(xf)

	if valid.size() > 0:
		var mm := MultiMesh.new()
		mm.transform_format = MultiMesh.TRANSFORM_3D
		mm.mesh = _grass_mesh
		mm.instance_count = valid.size()
		for i in range(valid.size()):
			mm.set_instance_transform(i, valid[i])
		var mmi := MultiMeshInstance3D.new()
		mmi.multimesh = mm
		mmi.material_override = _grass_mat
		mmi.cast_shadow = GeometryInstance3D.SHADOW_CASTING_SETTING_OFF
		chunk_root.add_child(mmi)

func _build_grass_tuft_mesh() -> ArrayMesh:
	var st := SurfaceTool.new()
	st.begin(Mesh.PRIMITIVE_TRIANGLES)
	for a in [0.0, PI / 3.0, 2.0 * PI / 3.0]:
		var dx: float = cos(a) * 0.45
		var dz: float = sin(a) * 0.45
		var v0 := Vector3(-dx, 0.0, -dz)
		var v1 := Vector3(dx, 0.0, dz)
		var v2 := Vector3(0.0, 0.85, 0.0)
		st.set_normal(Vector3(0.0, 1.0, 0.0))
		st.add_vertex(v0)
		st.add_vertex(v1)
		st.add_vertex(v2)
	return st.commit()

func _build_water_lake() -> void:
	var plane := PlaneMesh.new()
	plane.size = Vector2(LAKE_RADIUS * 2.35, LAKE_RADIUS * 2.35)
	plane.subdivide_width = 36
	plane.subdivide_depth = 36

	_water_mat = ShaderMaterial.new()
	_water_mat.shader = load("res://shaders/water.gdshader") as Shader
	_water_mat.set_shader_parameter("lake_center", LAKE_CENTER)
	_water_mat.set_shader_parameter("lake_radius", LAKE_RADIUS)

	var mi := MeshInstance3D.new()
	mi.mesh = plane
	mi.material_override = _water_mat
	mi.position = Vector3(LAKE_CENTER.x, WATER_LEVEL, LAKE_CENTER.y)
	mi.cast_shadow = GeometryInstance3D.SHADOW_CASTING_SETTING_OFF
	add_child(mi)

func set_water_sky_reflection(col: Color) -> void:
	if _water_mat:
		_water_mat.set_shader_parameter("sky_reflect", col)

func _build_spline_highway() -> void:
	# Smooth curved scenic bypass road along the east/south hills using Curve3D
	var curve := Curve3D.new()
	var ctrl_pts: Array[Vector3] = [
		Vector3(112, 0.0, -90),
		Vector3(142, 0.0, -35),
		Vector3(136, 0.0, 28),
		Vector3(146, 0.0, 96),
		Vector3(98, 0.0, 148),
		Vector3(24, 0.0, 152),
		Vector3(-64, 0.0, 142),
		Vector3(-130, 0.0, 112),
	]
	for p in ctrl_pts:
		var py: float = maxf(WATER_LEVEL + 1.0, get_height_at(p.x, p.z)) + 0.14
		curve.add_point(Vector3(p.x, py, p.z))

	# Smooth Bezier handles along curve direction
	for i in range(curve.point_count):
		var prev_p: Vector3 = curve.get_point_position(maxi(0, i - 1))
		var next_p: Vector3 = curve.get_point_position(mini(curve.point_count - 1, i + 1))
		var tangent: Vector3 = (next_p - prev_p).normalized() * 14.0
		curve.set_point_in(i, -tangent)
		curve.set_point_out(i, tangent)

	var baked_len: float = curve.get_baked_length()
	var seg_count: int = 72
	var road_half_w: float = 5.4
	var st := SurfaceTool.new()
	st.begin(Mesh.PRIMITIVE_TRIANGLES)

	for i in range(seg_count):
		var d0: float = baked_len * float(i) / float(seg_count)
		var d1: float = baked_len * float(i + 1) / float(seg_count)
		var p0: Vector3 = curve.sample_baked(d0)
		var p1: Vector3 = curve.sample_baked(d1)
		p0.y = maxf(WATER_LEVEL + 0.9, get_height_at(p0.x, p0.z)) + 0.14
		p1.y = maxf(WATER_LEVEL + 0.9, get_height_at(p1.x, p1.z)) + 0.14

		var fwd: Vector3 = (p1 - p0).normalized()
		var right: Vector3 = fwd.cross(Vector3.UP).normalized() * road_half_w

		var l0: Vector3 = p0 - right
		var r0: Vector3 = p0 + right
		var l1: Vector3 = p1 - right
		var r1: Vector3 = p1 + right

		var v0: float = float(i) * 0.25
		var v1: float = float(i + 1) * 0.25

		st.set_uv(Vector2(0.0, v0)); st.add_vertex(l0)
		st.set_uv(Vector2(1.0, v0)); st.add_vertex(r0)
		st.set_uv(Vector2(1.0, v1)); st.add_vertex(r1)

		st.set_uv(Vector2(0.0, v0)); st.add_vertex(l0)
		st.set_uv(Vector2(1.0, v1)); st.add_vertex(r1)
		st.set_uv(Vector2(0.0, v1)); st.add_vertex(l1)

	st.generate_normals()
	var road_mesh: ArrayMesh = st.commit()
	var mi := MeshInstance3D.new()
	mi.mesh = road_mesh
	var road_mat: StandardMaterial3D = PBRTextures.make_asphalt_material()
	road_mat.uv1_scale = Vector3(2.0, 2.0, 1.0)
	mi.material_override = road_mat
	mi.cast_shadow = GeometryInstance3D.SHADOW_CASTING_SETTING_OFF
	add_child(mi)

	var body := StaticBody3D.new()
	var col := CollisionShape3D.new()
	col.shape = road_mesh.create_trimesh_shape()
	body.add_child(col)
	add_child(body)
