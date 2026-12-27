extends RefCounted
class_name PBRTextures

## Procedural seamless PBR texture generator (albedo, roughness, normal)
## Runs fast on startup, zero external files needed, Android ETC2/RGBA safe.

static var _contact_shadow_tex: ImageTexture = null

static func _hash(x: int, y: int, seed_val: int) -> float:
	var n: int = (x * 374761393 + y * 668265263 + seed_val * 1442695041) & 0x7FFFFFFF
	n = ((n ^ (n >> 13)) * 1274126177) & 0x7FFFFFFF
	return float((n ^ (n >> 16)) & 0xFFFF) / 65535.0

static func _build_normal_from_heights(heights: PackedFloat32Array, w: int, h: int, strength: float) -> ImageTexture:
	var img: Image = Image.create(w, h, false, Image.FORMAT_RGBA8)
	for y in range(h):
		var ym: int = (y - 1 + h) % h
		var yp: int = (y + 1) % h
		for x in range(w):
			var xm: int = (x - 1 + w) % w
			var xp: int = (x + 1) % w
			var dx: float = (heights[y * w + xp] - heights[y * w + xm]) * strength
			var dy: float = (heights[yp * w + x] - heights[ym * w + x]) * strength
			var nx: float = -dx
			var ny: float = -dy
			var nz: float = 1.0
			var inv_len: float = 1.0 / sqrt(nx * nx + ny * ny + nz * nz)
			img.set_pixel(x, y, Color(
				nx * inv_len * 0.5 + 0.5,
				ny * inv_len * 0.5 + 0.5,
				nz * inv_len * 0.5 + 0.5,
				1.0
			))
	img.generate_mipmaps()
	return ImageTexture.create_from_image(img)

static func make_asphalt_material() -> StandardMaterial3D:
	var w: int = 256
	var h: int = 256
	var alb: Image = Image.create(w, h, false, Image.FORMAT_RGBA8)
	var rgh: Image = Image.create(w, h, false, Image.FORMAT_RGBA8)
	var heights: PackedFloat32Array = PackedFloat32Array()
	heights.resize(w * h)

	for y in range(h):
		for x in range(w):
			var n1: float = _hash(x, y, 11)
			var n2: float = _hash(x >> 2, y >> 2, 23)
			var n3: float = _hash(x >> 4, y >> 4, 37)
			var wear: float = sin(float(x) / float(w) * TAU * 2.0) * 0.5 + 0.5
			var base_h: float = n1 * 0.45 + n2 * 0.35 + n3 * 0.20
			heights[y * w + x] = base_h
			var tone: float = 0.085 + base_h * 0.068 - wear * 0.015
			# Occasional faint micro-crack line
			var crack_v: float = absf(sin(float(y) * 0.17 + n3 * 4.5) * cos(float(x) * 0.11 + n2 * 3.0))
			if crack_v > 0.992:
				tone *= 0.45
				heights[y * w + x] = 0.05
			alb.set_pixel(x, y, Color(tone * 0.98, tone * 1.0, tone * 1.05, 1.0))
			var rough: float = clampf(0.72 + (1.0 - wear) * 0.16 + (n1 - 0.5) * 0.12, 0.58, 0.96)
			rgh.set_pixel(x, y, Color(rough, rough, rough, 1.0))

	alb.generate_mipmaps()
	rgh.generate_mipmaps()

	var mat := StandardMaterial3D.new()
	mat.albedo_texture = ImageTexture.create_from_image(alb)
	mat.roughness_texture = ImageTexture.create_from_image(rgh)
	mat.roughness = 1.0
	mat.metallic = 0.04
	mat.normal_enabled = true
	mat.normal_texture = _build_normal_from_heights(heights, w, h, 2.2)
	mat.normal_scale = 0.85
	mat.uv1_scale = Vector3(44.0, 44.0, 1.0)
	mat.texture_filter = BaseMaterial3D.TEXTURE_FILTER_LINEAR_WITH_MIPMAPS_ANISOTROPIC
	return mat

static func make_sidewalk_material() -> StandardMaterial3D:
	var w: int = 256
	var h: int = 256
	var alb: Image = Image.create(w, h, false, Image.FORMAT_RGBA8)
	var rgh: Image = Image.create(w, h, false, Image.FORMAT_RGBA8)
	var heights: PackedFloat32Array = PackedFloat32Array()
	heights.resize(w * h)
	var tile: int = 64

	for y in range(h):
		for x in range(w):
			var tx: int = x % tile
			var ty: int = y % tile
			var is_seam: bool = tx < 3 or ty < 3
			var tile_var: float = (_hash(x / tile, y / tile, 71) - 0.5) * 0.06
			var grain: float = (_hash(x, y, 53) - 0.5) * 0.045
			var ht: float = 0.25 if is_seam else (0.78 + grain * 2.0)
			heights[y * w + x] = ht
			var c: float = (0.24 if is_seam else 0.42) + tile_var + grain
			alb.set_pixel(x, y, Color(c * 1.01, c * 0.99, c * 0.94, 1.0))
			var rough: float = 0.94 if is_seam else clampf(0.82 + grain, 0.72, 0.95)
			rgh.set_pixel(x, y, Color(rough, rough, rough, 1.0))

	alb.generate_mipmaps()
	rgh.generate_mipmaps()

	var mat := StandardMaterial3D.new()
	mat.albedo_texture = ImageTexture.create_from_image(alb)
	mat.roughness_texture = ImageTexture.create_from_image(rgh)
	mat.roughness = 1.0
	mat.metallic = 0.0
	mat.normal_enabled = true
	mat.normal_texture = _build_normal_from_heights(heights, w, h, 3.0)
	mat.normal_scale = 0.75
	mat.uv1_scale = Vector3(6.0, 6.0, 1.0)
	mat.texture_filter = BaseMaterial3D.TEXTURE_FILTER_LINEAR_WITH_MIPMAPS_ANISOTROPIC
	return mat

static func make_curb_material() -> StandardMaterial3D:
	var w: int = 128
	var h: int = 32
	var img: Image = Image.create(w, h, false, Image.FORMAT_RGBA8)
	for y in range(h):
		for x in range(w):
			var band: bool = (x / 32) % 2 == 0
			var grain: float = (_hash(x, y, 97) - 0.5) * 0.06
			var c: Color = Color(0.82 + grain, 0.68 + grain, 0.16 + grain * 0.5) if band else Color(0.11 + grain, 0.11 + grain, 0.12 + grain)
			img.set_pixel(x, y, c)
	img.generate_mipmaps()
	var mat := StandardMaterial3D.new()
	mat.albedo_texture = ImageTexture.create_from_image(img)
	mat.roughness = 0.85
	mat.uv1_scale = Vector3(8.0, 1.0, 1.0)
	return mat

static func make_facade_material(base: Color, accent: Color, rows: int, cols: int, seed_val: int) -> StandardMaterial3D:
	var w: int = 256
	var h: int = 256
	var alb: Image = Image.create(w, h, false, Image.FORMAT_RGBA8)
	var rgh: Image = Image.create(w, h, false, Image.FORMAT_RGBA8)
	var emi: Image = Image.create(w, h, false, Image.FORMAT_RGBA8)
	var heights: PackedFloat32Array = PackedFloat32Array()
	heights.resize(w * h)
	heights.fill(0.72)

	alb.fill(base)
	rgh.fill(Color(0.86, 0.86, 0.86, 1.0))
	emi.fill(Color(0.0, 0.0, 0.0, 1.0))

	# Subtle stucco plaster grain across wall
	for y in range(h):
		var vert_dirt: float = 1.0 - (float(y) / float(h)) * 0.16
		for x in range(w):
			var g: float = (_hash(x, y, seed_val) - 0.5) * 0.055
			var px: Color = Color(
				clampf(base.r * vert_dirt + g, 0.0, 1.0),
				clampf(base.g * vert_dirt + g, 0.0, 1.0),
				clampf(base.b * vert_dirt + g, 0.0, 1.0),
				1.0
			)
			alb.set_pixel(x, y, px)
			heights[y * w + x] = 0.72 + g * 1.4

	var cw: int = int(float(w) / float(cols))
	var ch: int = int(float(h) / float(rows))

	# Horizontal floor cornices & balcony ledges
	for r in range(rows + 1):
		var ry: int = mini(h - 6, r * ch)
		alb.fill_rect(Rect2i(0, ry, w, 5), accent)
		for py in range(ry, mini(h, ry + 5)):
			for px in range(w):
				heights[py * w + px] = 0.96

	# Recessed windows with reflective glass, frames, curtains, and occasional warm room glow
	for r in range(rows):
		for c in range(cols):
			var wx: int = c * cw + int(float(cw) * 0.16)
			var wy: int = r * ch + int(float(ch) * 0.20)
			var ww: int = int(float(cw) * 0.68)
			var wh: int = int(float(ch) * 0.58)
			# Outer frame / sill
			alb.fill_rect(Rect2i(maxi(0, wx - 2), maxi(0, wy - 2), mini(w - wx + 2, ww + 4), mini(h - wy + 2, wh + 4)), accent.darkened(0.5))
			# Window glass interior
			var lit_roll: float = _hash(c + 3, r + 5, seed_val + 41)
			var is_lit: bool = lit_roll > 0.68
			var glass_base: Color = Color(0.09, 0.13, 0.19) if not is_lit else Color(0.45, 0.34, 0.20)
			for py in range(wy, mini(h, wy + wh)):
				var grad: float = float(py - wy) / maxf(1.0, float(wh))
				var row_col: Color = glass_base.lerp(Color(0.24, 0.36, 0.50), (1.0 - grad) * 0.45) if not is_lit else glass_base.lerp(Color(0.75, 0.56, 0.30), (1.0 - grad) * 0.35)
				for px in range(wx, mini(w, wx + ww)):
					alb.set_pixel(px, py, row_col)
					# Glossy glass roughness
					rgh.set_pixel(px, py, Color(0.14, 0.14, 0.14, 1.0))
					heights[py * w + px] = 0.22
					if is_lit:
						emi.set_pixel(px, py, Color(0.85, 0.62, 0.30, 1.0))
			# Mullion divider
			var mx: int = wx + int(float(ww) * 0.5)
			alb.fill_rect(Rect2i(mx, wy, 2, wh), accent.darkened(0.55))
			rgh.fill_rect(Rect2i(mx, wy, 2, wh), Color(0.75, 0.75, 0.75, 1.0))
			# Ground-floor dark shopfront awning
			if r == rows - 1:
				var awning_col: Color = accent.lerp(Color(0.18, 0.22, 0.28), 0.35)
				alb.fill_rect(Rect2i(maxi(0, wx - 4), maxi(0, wy - 4), mini(w - wx + 4, ww + 8), 8), awning_col)

	alb.generate_mipmaps()
	rgh.generate_mipmaps()
	emi.generate_mipmaps()

	var mat := StandardMaterial3D.new()
	mat.albedo_texture = ImageTexture.create_from_image(alb)
	mat.roughness_texture = ImageTexture.create_from_image(rgh)
	mat.roughness = 1.0
	mat.metallic = 0.08
	mat.normal_enabled = true
	mat.normal_texture = _build_normal_from_heights(heights, w, h, 3.6)
	mat.normal_scale = 0.9
	mat.emission_enabled = true
	mat.emission_texture = ImageTexture.create_from_image(emi)
	mat.emission_energy_multiplier = 0.22
	mat.texture_filter = BaseMaterial3D.TEXTURE_FILTER_LINEAR_WITH_MIPMAPS_ANISOTROPIC
	return mat

static func get_contact_shadow_texture() -> ImageTexture:
	if _contact_shadow_tex != null:
		return _contact_shadow_tex
	var size: int = 64
	var img: Image = Image.create(size, size, false, Image.FORMAT_RGBA8)
	var center: float = float(size) * 0.5
	for y in range(size):
		for x in range(size):
			var dx: float = (float(x) - center + 0.5) / center
			var dy: float = (float(y) - center + 0.5) / center
			var dist: float = sqrt(dx * dx + dy * dy)
			var alpha: float = clampf(1.0 - dist, 0.0, 1.0)
			alpha = alpha * alpha * 0.58
			img.set_pixel(x, y, Color(0.0, 0.0, 0.0, alpha))
	_contact_shadow_tex = ImageTexture.create_from_image(img)
	return _contact_shadow_tex
