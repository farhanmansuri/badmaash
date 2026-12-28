shader_type spatial;

// RGBA Splat Mapping Terrain Shader
// R = Grass, G = Dirt/Soil, B = Cliff Rock, A = Dry Sand / Shoreline

uniform sampler2D splat_map : filter_linear, repeat_disable;
uniform vec3 grass_color : source_color = vec3(0.22, 0.33, 0.14);
uniform vec3 dirt_color : source_color = vec3(0.36, 0.26, 0.17);
uniform vec3 rock_color : source_color = vec3(0.31, 0.30, 0.29);
uniform vec3 sand_color : source_color = vec3(0.62, 0.54, 0.38);

varying vec3 v_world_pos;

float hash2(vec2 p) {
	p = fract(p * vec2(127.1, 311.7));
	p += dot(p, p + 19.19);
	return fract(p.x * p.y);
}

float vnoise(vec2 p) {
	vec2 i = floor(p);
	vec2 f = fract(p);
	f = f * f * (3.0 - 2.0 * f);
	return mix(
		mix(hash2(i), hash2(i + vec2(1.0, 0.0)), f.x),
		mix(hash2(i + vec2(0.0, 1.0)), hash2(i + vec2(1.0, 1.0)), f.x),
		f.y
	);
}

void vertex() {
	v_world_pos = (MODEL_MATRIX * vec4(VERTEX, 1.0)).xyz;
}

void fragment() {
	vec4 w = texture(splat_map, UV);
	float sum_w = max(w.r + w.g + w.b + w.a, 0.001);
	w /= sum_w;

	// Multi-scale world-space micro detail so no repetitive pattern shows up
	float n_fine = vnoise(v_world_pos.xz * 0.45);
	float n_mid = vnoise(v_world_pos.xz * 0.11);
	float n_macro = vnoise(v_world_pos.xz * 0.025);
	float det = 0.78 + (n_fine * 0.45 + n_mid * 0.35 + n_macro * 0.20) * 0.42;

	vec3 c_grass = grass_color * (det * mix(0.86, 1.12, n_macro));
	vec3 c_dirt = dirt_color * (det * mix(0.88, 1.1, n_mid));
	vec3 c_rock = rock_color * (0.72 + n_fine * 0.35 + step(0.55, n_mid) * 0.12);
	vec3 c_sand = sand_color * (0.88 + n_fine * 0.22);

	vec3 albedo = c_grass * w.r + c_dirt * w.g + c_rock * w.b + c_sand * w.a;
	ALBEDO = albedo;
	ROUGHNESS = clamp(0.82 * w.r + 0.90 * w.g + 0.78 * w.b + 0.94 * w.a, 0.65, 0.98);
	METALLIC = 0.0;
}
