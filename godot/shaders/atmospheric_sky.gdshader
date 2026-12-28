shader_type sky;

// Atmospheric Scattering (Rayleigh + Mie) + Mobile-Friendly Raymarched Volumetric Clouds

uniform vec3 rayleigh_zenith : source_color = vec3(0.14, 0.36, 0.72);
uniform vec3 rayleigh_horizon : source_color = vec3(0.76, 0.80, 0.86);
uniform vec3 sunset_tint : source_color = vec3(0.98, 0.48, 0.22);
uniform vec3 night_zenith : source_color = vec3(0.015, 0.025, 0.06);
uniform vec3 night_horizon : source_color = vec3(0.06, 0.09, 0.15);
uniform float cloud_coverage : hint_range(0.0, 1.0) = 0.48;
uniform float cloud_density : hint_range(0.1, 2.0) = 0.92;
uniform float cloud_speed : hint_range(0.0, 0.1) = 0.012;
uniform int cloud_steps : hint_range(4, 16) = 8;

float hash21(vec2 p) {
	p = fract(p * vec2(123.34, 456.21));
	p += dot(p, p + 45.32);
	return fract(p.x * p.y);
}

float noise2(vec2 p) {
	vec2 i = floor(p);
	vec2 f = fract(p);
	f = f * f * (3.0 - 2.0 * f);
	float a = hash21(i);
	float b = hash21(i + vec2(1.0, 0.0));
	float c = hash21(i + vec2(0.0, 1.0));
	float d = hash21(i + vec2(1.0, 1.0));
	return mix(mix(a, b, f.x), mix(c, d, f.x), f.y);
}

float fbm(vec2 p) {
	float v = 0.0;
	float a = 0.5;
	mat2 rot = mat2(vec2(0.8, 0.6), vec2(-0.6, 0.8));
	for (int i = 0; i < 4; i++) {
		v += a * noise2(p);
		p = rot * p * 2.02;
		a *= 0.5;
	}
	return v;
}

float sample_cloud(vec3 p, float height_frac) {
	vec2 uv = p.xz * 0.00055 + vec2(TIME * cloud_speed, TIME * cloud_speed * 0.35);
	float base = fbm(uv);
	float shape = smoothstep(1.0 - cloud_coverage, 1.0 - cloud_coverage + 0.34, base);
	// Soft billowing vertical thickness profile
	float profile = smoothstep(0.0, 0.25, height_frac) * smoothstep(1.0, 0.55, height_frac);
	return shape * profile * cloud_density;
}

void sky() {
	vec3 dir = normalize(EYEDIR);
	vec3 sun_dir = LIGHT0_ENABLED ? normalize(LIGHT0_DIRECTION) : normalize(vec3(0.4, 0.6, 0.5));
	float sun_h = sun_dir.y;

	// Day / sunset / night blend factors driven by sun elevation
	float day_amt = smoothstep(-0.08, 0.22, sun_h);
	float sunset_amt = exp(-pow((sun_h - 0.04) * 5.2, 2.0));

	float up = clamp(dir.y, 0.0, 1.0);
	float horizon_curve = pow(1.0 - up, 3.2);

	// Rayleigh sky scattering gradient
	vec3 day_sky = mix(rayleigh_zenith, rayleigh_horizon, horizon_curve);
	vec3 dusk_sky = mix(day_sky, sunset_tint, sunset_amt * pow(1.0 - up, 1.8) * 0.88);
	vec3 nite_sky = mix(night_zenith, night_horizon, horizon_curve);
	vec3 sky_col = mix(nite_sky, dusk_sky, day_amt);

	// Mie forward sun scattering & solar disk
	float mu = max(dot(dir, sun_dir), 0.0);
	float mie_halo = pow(mu, 10.0) * (0.28 + sunset_amt * 0.55) * day_amt;
	float sun_disk = smoothstep(0.9990, 0.9996, mu) * 3.8 * smoothstep(-0.03, 0.06, sun_h);
	vec3 sun_col = mix(sunset_tint, vec3(1.0, 0.95, 0.85), smoothstep(0.02, 0.32, sun_h));
	sky_col += sun_col * (mie_halo + sun_disk);

	// Subtle night stars
	if (day_amt < 0.35 && dir.y > 0.05) {
		vec2 suv = floor(dir.xz / max(0.12, dir.y) * 180.0);
		float st = hash21(suv);
		if (st > 0.9965) {
			sky_col += vec3(0.75, 0.82, 1.0) * (1.0 - day_amt * 2.8) * (0.4 + 0.6 * fract(st * 17.0));
		}
	}

	// Ground hemisphere haze below horizon
	if (dir.y < 0.0) {
		vec3 ground_col = mix(vec3(0.04, 0.045, 0.055), vec3(0.26, 0.25, 0.23), day_amt);
		sky_col = mix(sky_col, ground_col, smoothstep(0.0, -0.22, dir.y));
	} else {
		// Raymarched 3D volumetric cloud layer (altitude 900m - 1700m)
		float t_min = 900.0 / max(dir.y, 0.06);
		float t_max = 1700.0 / max(dir.y, 0.06);
		float dt = (t_max - t_min) / float(cloud_steps);
		float trans = 1.0;
		vec3 cloud_light = vec3(0.0);
		vec3 lit_base = mix(vec3(0.12, 0.14, 0.20), mix(vec3(1.0, 0.72, 0.48), vec3(1.0, 0.98, 0.94), smoothstep(0.04, 0.32, sun_h)), day_amt);
		vec3 shade_base = mix(vec3(0.03, 0.04, 0.07), vec3(0.42, 0.46, 0.56), day_amt);
		float hg_boost = pow(mu, 4.0) * 0.45 * day_amt;

		for (int i = 0; i < 16; i++) {
			if (i >= cloud_steps) {
				break;
			}
			float hf = (float(i) + 0.5) / float(cloud_steps);
			float t = mix(t_min, t_max, hf);
			vec3 pos = dir * t;
			float dens = sample_cloud(pos, hf);
			if (dens > 0.01) {
				float sun_atten = sample_cloud(pos + sun_dir * 260.0, clamp(hf + 0.22, 0.0, 1.0));
				float direct = exp(-sun_atten * 2.1);
				vec3 c_col = mix(shade_base, lit_base, clamp(direct * 0.8 + hf * 0.35 + hg_boost, 0.0, 1.0));
				float step_alpha = 1.0 - exp(-dens * dt * 0.0028);
				cloud_light += trans * c_col * step_alpha;
				trans *= (1.0 - step_alpha);
				if (trans < 0.05) {
					break;
				}
			}
		}
		float horiz_fade = smoothstep(0.02, 0.20, dir.y);
		sky_col = mix(sky_col, cloud_light + sky_col * trans, horiz_fade);
	}

	COLOR = sky_col;
}
