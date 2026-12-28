shader_type spatial;
render_mode blend_mix, depth_draw_opaque, cull_back;

// Mobile-friendly Water Shader: animated waves, Fresnel reflection, depth-tint & shore foam

uniform vec3 shallow_color : source_color = vec3(0.10, 0.44, 0.48);
uniform vec3 deep_color : source_color = vec3(0.03, 0.14, 0.26);
uniform vec3 foam_color : source_color = vec3(0.88, 0.94, 0.96);
uniform vec3 sky_reflect : source_color = vec3(0.52, 0.70, 0.90);
uniform float wave_height = 0.16;
uniform float wave_speed = 1.25;
uniform vec2 lake_center = vec2(212.0, 24.0);
uniform float lake_radius = 68.0;

varying vec3 v_world_pos;
varying float v_wave;

void vertex() {
	vec3 wp = (MODEL_MATRIX * vec4(VERTEX, 1.0)).xyz;
	float w1 = sin(wp.x * 0.22 + TIME * wave_speed) * cos(wp.z * 0.18 + TIME * wave_speed * 0.8);
	float w2 = sin((wp.x * 0.41 - wp.z * 0.33) + TIME * wave_speed * 1.45) * 0.5;
	float h = (w1 + w2) * wave_height;
	VERTEX.y += h;
	v_wave = h;
	v_world_pos = (MODEL_MATRIX * vec4(VERTEX, 1.0)).xyz;
}

void fragment() {
	// Analytical wave normal perturbation
	float dx = cos(v_world_pos.x * 0.48 + TIME * wave_speed * 1.4) * 0.18 + cos(v_world_pos.z * 0.31 - TIME * wave_speed) * 0.08;
	float dz = sin(v_world_pos.z * 0.44 + TIME * wave_speed * 1.25) * 0.18 - sin(v_world_pos.x * 0.35 + TIME * wave_speed * 0.9) * 0.08;
	vec3 n = normalize(vec3(dx, 1.0, dz));

	// Analytical distance-to-shore depth factor (0 = shoreline, 1 = deep center)
	float dist_edge = clamp((lake_radius - length(v_world_pos.xz - lake_center)) / (lake_radius * 0.55), 0.0, 1.0);
	vec3 water_col = mix(shallow_color, deep_color, smoothstep(0.0, 1.0, dist_edge));

	// Fresnel reflection
	float fresnel = pow(1.0 - max(dot(normalize(VIEW), n), 0.0), 3.4);
	water_col = mix(water_col, sky_reflect, clamp(fresnel * 0.72, 0.0, 0.78));

	// Animated shoreline foam band + crest highlights
	float foam_wave = sin(v_world_pos.x * 0.6 + v_world_pos.z * 0.5 + TIME * 2.1) * 0.03;
	float foam = smoothstep(0.16 + foam_wave, 0.02, dist_edge) + smoothstep(0.18, 0.24, v_wave) * 0.35;
	water_col = mix(water_col, foam_color, clamp(foam, 0.0, 0.75));

	ALBEDO = water_col;
	ROUGHNESS = mix(0.06, 0.22, clamp(foam, 0.0, 1.0));
	METALLIC = 0.08;
	ALPHA = clamp(0.68 + dist_edge * 0.26 + fresnel * 0.2, 0.62, 0.96);
}
