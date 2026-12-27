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
var rider_mount: Node3D

func setup(model_path: String, v_name: String, max_spd: float, bike: bool, target_len: float = 4.2, rot_y: float = 0.0, fix_mint_pbr: bool = false) -> void:
	vehicle_name = v_name
	max_speed = max_spd
	is_bike = bike

	var col := CollisionShape3D.new()
	var box := BoxShape3D.new()
	box.size = Vector3(0.95, 1.25, target_len * 0.92) if bike else Vector3(1.85, 1.45, target_len * 0.92)
	col.shape = box
	col.position = Vector3(0, box.size.y * 0.5, 0)
	add_child(col)

	body_mount = Node3D.new()
	add_child(body_mount)

	rider_mount = Node3D.new()
	rider_mount.position = Vector3(0, 0.52, -0.22) if bike else Vector3(0, 0.25, 0.2)
	body_mount.add_child(rider_mount)

	if ResourceLoader.exists(model_path):
		var packed := load(model_path) as PackedScene
		if packed:
			var inst := packed.instantiate()
			inst.rotation.y = rot_y
			body_mount.add_child(inst)
			_normalize_model(inst, target_len, fix_mint_pbr)
			_collect_wheels(inst)

func _compute_aabb(node: Node) -> AABB:
	var result := AABB()
	var has_any := false
	var stack: Array = [node]
	while stack.size() > 0:
		var cur: Node = stack.pop_back()
		if cur is MeshInstance3D:
			var mi: MeshInstance3D = cur
			if mi.mesh:
				var local_bb: AABB = mi.get_aabb()
				var corners: Array[Vector3] = [
					local_bb.position,
					local_bb.position + Vector3(local_bb.size.x, 0, 0),
					local_bb.position + Vector3(0, local_bb.size.y, 0),
					local_bb.position + Vector3(0, 0, local_bb.size.z),
					local_bb.position + Vector3(local_bb.size.x, local_bb.size.y, 0),
					local_bb.position + Vector3(local_bb.size.x, 0, local_bb.size.z),
					local_bb.position + Vector3(0, local_bb.size.y, local_bb.size.z),
					local_bb.position + local_bb.size,
				]
				var xform: Transform3D = body_mount.global_transform.affine_inverse() * mi.global_transform
				for pt in corners:
					var wp: Vector3 = xform * pt
					if not has_any:
						result = AABB(wp, Vector3.ZERO)
						has_any = true
					else:
						result = result.expand(wp)
		for child in cur.get_children():
			stack.append(child)
	return result

func _normalize_model(inst: Node3D, target_len: float, fix_mint_pbr: bool) -> void:
	# Defer-safe measurement using local node transforms
	var bb := _compute_local_aabb(inst, Transform3D.IDENTITY.rotated(Vector3.UP, inst.rotation.y))
	if bb.size.length() < 0.01:
		return
	var longest: float = maxf(bb.size.x, bb.size.z)
	if longest > 0.01:
		var s: float = target_len / longest
		inst.scale = Vector3.ONE * s
		# Recompute scaled bounds to center X/Z and ground tires cleanly on y = 0
		var scaled_min_y: float = bb.position.y * s
		var scaled_cx: float = (bb.position.x + bb.size.x * 0.5) * s
		var scaled_cz: float = (bb.position.z + bb.size.z * 0.5) * s
		inst.position = Vector3(-scaled_cx, -scaled_min_y, -scaled_cz)

	if fix_mint_pbr:
		_fix_materials(inst)

func _compute_local_aabb(node: Node, parent_xf: Transform3D) -> AABB:
	var xf: Transform3D = parent_xf
	if node is Node3D:
		xf = parent_xf * (node as Node3D).transform
	var out := AABB()
	var found := false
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
		var cbb := _compute_local_aabb(child, xf)
		if cbb.size.length() > 0.0001 or (child is MeshInstance3D):
			if not found:
				out = cbb
				found = true
			else:
				out = out.merge(cbb)
	return out

func _fix_materials(node: Node) -> void:
	if node is MeshInstance3D:
		var mi: MeshInstance3D = node
		if mi.mesh:
			for i in range(mi.mesh.get_surface_count()):
				var mat := mi.get_active_material(i)
				if mat is StandardMaterial3D:
					var dup := (mat as StandardMaterial3D).duplicate() as StandardMaterial3D
					# Mint GLBs often ship metallic=1.0 which turns dark/blown-out under Vulkan sky
					if dup.metallic > 0.7:
						dup.metallic = 0.14
					if dup.roughness < 0.25:
						dup.roughness = 0.42
					dup.metallic_texture = null
					mi.set_surface_override_material(i, dup)
	for child in node.get_children():
		_fix_materials(child)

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
		var dir_sign: float = 1.0 if speed >= 0.0 else -1.0
		rotation.y += steer_angle * steer_rate * dir_sign * minf(1.0, absf(speed) / 6.0) * delta

	var forward := Vector3(sin(rotation.y), 0.0, cos(rotation.y))
	velocity.x = forward.x * speed
	velocity.z = forward.z * speed
	velocity.y = -2.0 if is_on_floor() else velocity.y - 18.0 * delta
	move_and_slide()

	if body_mount and is_bike:
		var want_roll: float = clampf(steer_input * (absf(speed) / max_speed) * 0.34, -0.34, 0.34)
		body_mount.rotation.z = lerp(body_mount.rotation.z, want_roll, minf(1.0, delta * 8.0))

	wheel_spin += speed * delta * 2.1
	for w in wheels:
		w.rotation.x = wheel_spin
