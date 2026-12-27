extends RefCounted
class_name PBRUtils

## Shared helpers for GLB AABB measurement, grounding, Mint PBR clamping, and contact shadows.

static func compute_local_aabb(node: Node, parent_xf: Transform3D) -> AABB:
	var xf: Transform3D = parent_xf
	if node is Node3D:
		xf = parent_xf * (node as Node3D).transform
	var out := AABB()
	var found: bool = false
	if node is MeshInstance3D:
		var mi: MeshInstance3D = node
		if mi.mesh:
			var bb: AABB = mi.get_aabb()
			for ix in [0, 1]:
				for iy in [0, 1]:
					for iz in [0, 1]:
						var pt := Vector3(
							bb.position.x + bb.size.x * float(ix),
							bb.position.y + bb.size.y * float(iy),
							bb.position.z + bb.size.z * float(iz)
						)
						var tp: Vector3 = xf * pt
						if not found:
							out = AABB(tp, Vector3.ZERO)
							found = true
						else:
							out = out.expand(tp)
	for child in node.get_children():
		var cbb: AABB = compute_local_aabb(child, xf)
		if cbb.size.length() > 0.0001 or (child is MeshInstance3D):
			if not found:
				out = cbb
				found = true
			else:
				out = out.merge(cbb)
	return out

static func normalize_by_height(inst: Node3D, target_h: float, ground_y: float = 0.0) -> AABB:
	var bb: AABB = compute_local_aabb(inst, Transform3D.IDENTITY.rotated(Vector3.UP, inst.rotation.y))
	if bb.size.y > 0.01:
		var s: float = target_h / bb.size.y
		inst.scale = Vector3.ONE * s
		inst.position.x = -((bb.position.x + bb.size.x * 0.5) * s)
		inst.position.y = ground_y - (bb.position.y * s)
		inst.position.z = -((bb.position.z + bb.size.z * 0.5) * s)
	return bb

static func normalize_by_length(inst: Node3D, target_len: float, ground_y: float = 0.0) -> AABB:
	var bb: AABB = compute_local_aabb(inst, Transform3D.IDENTITY.rotated(Vector3.UP, inst.rotation.y))
	var longest: float = maxf(bb.size.x, bb.size.z)
	if longest > 0.01:
		var s: float = target_len / longest
		inst.scale = Vector3.ONE * s
		inst.position.x = -((bb.position.x + bb.size.x * 0.5) * s)
		inst.position.y = ground_y - (bb.position.y * s)
		inst.position.z = -((bb.position.z + bb.size.z * 0.5) * s)
	return bb

static func fix_mint_materials(node: Node, is_vehicle: bool = false, is_foliage: bool = false) -> void:
	if node is MeshInstance3D:
		var mi: MeshInstance3D = node
		if mi.mesh:
			for i in range(mi.mesh.get_surface_count()):
				var mat: Material = mi.get_active_material(i)
				if mat is StandardMaterial3D:
					var dup: StandardMaterial3D = (mat as StandardMaterial3D).duplicate() as StandardMaterial3D
					# Mint GLBs ship metallic=1.0 & roughness=0 which render black/plastic under Vulkan sky
					if dup.metallic > 0.65:
						dup.metallic = 0.22 if is_vehicle else 0.06
					if is_foliage:
						dup.roughness = 0.86
						dup.metallic = 0.0
					elif is_vehicle:
						if dup.roughness < 0.25:
							dup.roughness = 0.34
						dup.clearcoat_enabled = true
						dup.clearcoat = 0.35
						dup.clearcoat_roughness = 0.22
					else:
						if dup.roughness < 0.38:
							dup.roughness = 0.62
					dup.metallic_texture = null
					dup.texture_filter = BaseMaterial3D.TEXTURE_FILTER_LINEAR_WITH_MIPMAPS_ANISOTROPIC
					mi.set_surface_override_material(i, dup)
	for child in node.get_children():
		fix_mint_materials(child, is_vehicle, is_foliage)

static func attach_contact_shadow(parent: Node3D, width: float, depth: float, y_offset: float = 0.025) -> MeshInstance3D:
	var quad := QuadMesh.new()
	quad.size = Vector2(width, depth)
	quad.orientation = PlaneMesh.FACE_Y
	var mat := StandardMaterial3D.new()
	mat.albedo_texture = PBRTextures.get_contact_shadow_texture()
	mat.transparency = BaseMaterial3D.TRANSPARENCY_ALPHA
	mat.shading_mode = BaseMaterial3D.SHADING_MODE_UNSHADED
	mat.cull_mode = BaseMaterial3D.CULL_DISABLED
	mat.no_depth_test = false
	var mi := MeshInstance3D.new()
	mi.mesh = quad
	mi.material_override = mat
	mi.position = Vector3(0.0, y_offset, 0.0)
	mi.cast_shadow = GeometryInstance3D.SHADOW_CASTING_SETTING_OFF
	parent.add_child(mi)
	return mi
