// 方向从观察点指向天空。线性 HDR 太阳的颜色、强度与场景方向光相同。
vec3 outdoorSky(vec3 ray) {
    vec3 sky = mix(vec3(.84, 1.12, 1.26), vec3(.075, .31, .78), sqrt(clamp(ray.y, 0.0, 1.0)));
    if (light.intensity > 0.0 && dot(light.direction, light.direction) > 1e-8) {
        float sun = max(dot(ray, normalize(-light.direction)), 0.0);
        float disk = smoothstep(.99965, .99978, sun);
        sky += light.color * light.intensity * (.24 * pow(sun, 18.0) + .4 * pow(sun, 230.0) + 3.5 * disk);
    }
    return sky;
}

#ifdef MATERIAL_LAKE
uniform float lakeTime;

// 每个波分量独立按像素足迹衰减。相位由长波调制，远处不留下整齐的平行条带。
vec3 lakeNormal(vec3 position) {
    vec2 p = position.xz;
    float footprint = max(length(dFdx(p)), length(dFdy(p)));
    p += vec2(sin(p.y * .45 + lakeTime * .23), cos(p.x * .37 - lakeTime * .18)) * 1.7;
    vec2 slope = vec2(.009, .016) * cos(dot(p, vec2(.32, .48)) + lakeTime * .7)
        * (1.0 - smoothstep(.36, 1.4, footprint));
    slope += vec2(.022, -.031) * cos(dot(p, vec2(1.4, -1.85)) + lakeTime * 1.2)
        * (1.0 - smoothstep(.18, .75, footprint));
    slope += vec2(-.02, .043) * cos(dot(p, vec2(-1.7, 3.8)) - lakeTime * 1.86)
        * (1.0 - smoothstep(.08, .36, footprint));
    return normalize(vec3(-slope.x, 1.0, -slope.y));
}

vec3 lakeSurface(vec3 lit, vec3 base, vec3 V, vec3 N) {
    float depth = 8.0;
    if (hasEngineTransmissionInput) {
        // 折射输入的 alpha 是正视深，零表示天空。把视深差换成水面法向厚度的近似值。
        vec3 eye = (view * vec4(fs_in.FragPos, 1.0)).xyz;
        float back = texelFetch(engineScreenSpaceInput, ivec2(gl_FragCoord.xy), 0).a;
        if (back > 0.0)
            depth = max(0.0, back + eye.z) * abs(viewPos.y - fs_in.FragPos.y) / max(-eye.z, .001);
    }
    float shallow = exp(-.65 * depth);
    float fresnel = .02 + .98 * pow(1.0 - clamp(dot(N, V), 0.0, 1.0), 5.0);
    vec3 body = mix(base * .67, base * 1.44 + vec3(.03, .14, .06), shallow);
    vec3 water = mix(mix(body, lit, .22 + .26 * shallow), outdoorSky(reflect(-V, N)), fresnel);
    float glint = smoothstep(.026, .053, N.x - .68*N.z);
    water += vec3(.18, .32, .32) * glint * glint;
    float crest = .23 + .065 * sin(lakeTime * 2.0 + dot(fs_in.FragPos.xz, vec2(2.8, 1.3)));
    return mix(water, vec3(.87, 1.07, 1.04), (1.0 - smoothstep(crest * .4, crest, depth)) * .78);
}
#endif
