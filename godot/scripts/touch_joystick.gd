extends Control
class_name TouchJoystick

var output: Vector2 = Vector2.ZERO
var _touch_index: int = -1
var _knob_pos: Vector2 = Vector2.ZERO
const MAX_RADIUS: float = 52.0

func _draw() -> void:
	var center: Vector2 = size * 0.5
	draw_circle(center, 62.0, Color(0.05, 0.08, 0.12, 0.62))
	draw_arc(center, 62.0, 0.0, TAU, 36, Color(0.96, 0.65, 0.14, 0.75), 2.5)
	draw_circle(center + _knob_pos, 26.0, Color(0.96, 0.65, 0.14, 0.94))
	draw_arc(center + _knob_pos, 26.0, 0.0, TAU, 24, Color(1, 0.94, 0.78, 0.85), 2.0)

func _gui_input(event: InputEvent) -> void:
	var center: Vector2 = size * 0.5
	if event is InputEventScreenTouch:
		var t_ev: InputEventScreenTouch = event
		if t_ev.pressed and _touch_index == -1:
			_touch_index = t_ev.index
			_update_knob(t_ev.position - center)
		elif not t_ev.pressed and t_ev.index == _touch_index:
			_reset()
	elif event is InputEventScreenDrag:
		var d_ev: InputEventScreenDrag = event
		if d_ev.index == _touch_index:
			_update_knob(d_ev.position - center)
	elif event is InputEventMouseButton:
		var m_ev: InputEventMouseButton = event
		if m_ev.pressed and m_ev.button_index == MOUSE_BUTTON_LEFT:
			_touch_index = 99
			_update_knob(m_ev.position - center)
		elif not m_ev.pressed and _touch_index == 99:
			_reset()
	elif event is InputEventMouseMotion:
		var mm_ev: InputEventMouseMotion = event
		if _touch_index == 99:
			_update_knob(mm_ev.position - center)

func _update_knob(delta: Vector2) -> void:
	if delta.length() > MAX_RADIUS:
		delta = delta.normalized() * MAX_RADIUS
	_knob_pos = delta
	output = Vector2(delta.x / MAX_RADIUS, -delta.y / MAX_RADIUS)
	queue_redraw()

func _reset() -> void:
	_touch_index = -1
	_knob_pos = Vector2.ZERO
	output = Vector2.ZERO
	queue_redraw()
