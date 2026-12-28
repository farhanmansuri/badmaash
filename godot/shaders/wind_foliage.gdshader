shader_type spatial;
render_mode cull_disabled;

// GPU Wind Sway Shader for trees, leaves & grass tufts (zero CPU physics cost)

uniform vec4 albedo_tint : source_color = vec4(0.24, 0.38, 0.16, 1.0);
uniform float wind_strength : hint_range(0.0, 0.6) = 0.14;
uniform float wind_speed : hint_range(0.2, 4.0) = 1.65;
uniform float sway_height_start = 0.15;

void vertex() {
	vec3 origin = MODEL_MATRIX[3].xyz;
	float phase = origin.x * 0.37 + origin.z * 0.29;
	float height_weight = clamp((VERTEX.y - sway_height_start) * 0.65, 0.0, 1.0);
	height_weight *= height_weight;
	float gust = sin(TIME * wind_speed + phase + VERTEX.x * 0.8) * 0.7
		+ sin(TIME * wind_speed * 2.1 + phase * 1.7 + VERTEX.z * 1.3) * 0.3;
	VERTEX.x += gust * wind_strength * height_weight;
	VERTEX.z += cos(TIME * wind_speed * 0.85 + phase) * wind_strength * 0.45 * height_weight;
}

void fragment() {
	ALBEDO = albedo_tint.rgb;
	ROUGHNESS = 0.86;
	METALLIC = 0.0;
}
