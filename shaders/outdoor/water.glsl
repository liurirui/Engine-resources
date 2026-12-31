#ifdef MATERIAL_LAKE


#ifdef MATERIAL_OUTDOOR_IBL
// 只叠加水面斜率，不移动顶点。波矢单位为弧度/米，深水重力波满足 ω² = g|k|。
vec2 waveSlope(vec2 p, float footprint, vec2 k, float steepness) {
    float frequency = length(k);
    float phase = dot(k, p) - sqrt(9.81 * frequency) * engineViewEnvironment.x;
    float weight = 1.0 - smoothstep(1.2, 3.14, frequency * footprint);
    return k * (steepness * weight * cos(phase) / frequency);
}
#endif

// 每个波分量独立按像素足迹衰减。
vec3 lakeNormal(vec3 position) {
    float lakeTime = engineViewEnvironment.x;
    vec2 p = position.xz;
    float footprint = max(length(dFdx(p)), length(dFdy(p)));
#ifdef MATERIAL_OUTDOOR_IBL
    // 缓慢变化的相位打散远景的交叉条纹。短波在接近像素采样上限前逐渐消退。
    p += 2.7 * sin(p.yx * vec2(.13, .17) + lakeTime * vec2(.19, -.15));
    vec2 slope = waveSlope(p, footprint, vec2( .63,  .37), .011)
               + waveSlope(p, footprint, vec2(-.28,  .93), .010)
               + waveSlope(p, footprint, vec2(1.19, -.83), .016)
               + waveSlope(p, footprint, vec2( .61, 1.92), .020)
               + waveSlope(p, footprint, vec2(2.73, 1.03), .027)
               + waveSlope(p, footprint, vec2(-2.1, 3.76), .030)
               + waveSlope(p, footprint, vec2(5.38, -3.9), .032)
               + waveSlope(p, footprint, vec2(4.65, 9.51), .036);
#else
    p += vec2(sin(p.y * .45 + lakeTime * .23), cos(p.x * .37 - lakeTime * .18)) * 1.7;
    vec2 slope = vec2(.009, .016) * cos(dot(p, vec2(.32, .48)) + lakeTime * .7)
        * (1.0 - smoothstep(.36, 1.4, footprint));
    slope += vec2(.022, -.031) * cos(dot(p, vec2(1.4, -1.85)) + lakeTime * 1.2)
        * (1.0 - smoothstep(.18, .75, footprint));
    slope += vec2(-.02, .043) * cos(dot(p, vec2(-1.7, 3.8)) - lakeTime * 1.86)
        * (1.0 - smoothstep(.08, .36, footprint));
#endif
    return normalize(vec3(-slope.x, 1.0, -slope.y));
}

// 保留真实折射坐标，只在采样点接近边界时淡出透射，避免拉长最后一排湖底纹素。
float lakeRefractionWeight(vec2 uv, vec2 extent) {
    vec2 margin = min(uv, 1.0 - uv) * extent;
    vec2 offset = abs(uv * extent - gl_FragCoord.xy);
    // 浅水的小偏移只需很窄的过渡区。大偏移按视口短边限宽，避免影响画面中央。
    vec2 width = max(vec2(.5), min(offset, vec2(.08 * min(extent.x, extent.y))));
    vec2 weight = smoothstep(vec2(0.0), width, margin);
    return weight.x * weight.y;
}

float lakeDepth(float fallback) {
    float depth = fallback;
    if (hasEngineTransmissionInput) {
        // 折射输入的 alpha 是正视深，零表示天空。把视深差换成水面法向厚度的近似值。
        vec3 eye = (view * vec4(fs_in.FragPos, 1.0)).xyz;
        float back = texelFetch(engineScreenSpaceInput, ivec2(gl_FragCoord.xy), 0).a;
        if (back > 0.0)
            depth = max(0.0, back + eye.z) * abs(viewPos.y - fs_in.FragPos.y) / max(-eye.z, .001);
    }
    return depth;
}

#ifndef MATERIAL_OUTDOOR_IBL
vec3 lakeSurface(vec3 lit, vec3 base, vec3 V, vec3 N) {
    float lakeTime = engineViewEnvironment.x;
    float depth = lakeDepth(8.0);
    float shallow = exp(-.58 * depth);
    float fresnel = .02 + .98 * pow(1.0 - clamp(dot(N, V), 0.0, 1.0), 5.0);
    vec3 body = mix(base * vec3(.64, .52, .72), base * 1.4 + vec3(.045, .15, .035), shallow);
    vec3 water = mix(mix(body, lit, .22 + .26 * shallow), outdoorSky(reflect(-V, N)), fresnel);
    vec2 p = fs_in.FragPos.xz;
    float broken = sin(dot(p, vec2(.44, .14)) + lakeTime*.31) + cos(dot(p, vec2(.21, .84)));
    float glint = smoothstep(.033, .055, N.x - .68*N.z) * smoothstep(-.65, .6, broken);
    water += vec3(.148, .23, .24) * glint * glint;
    float crest = .16 + .056 * sin(lakeTime * 2.0 + dot(fs_in.FragPos.xz, vec2(2.8, 1.3)));
    vec3 natural = mix(water, vec3(.87, 1.07, 1.04), (1.0 - smoothstep(crest * .4, crest, depth)) * .46);
    if (engineSceneStyle.x == 0.0) return natural;
    // 以世界米为单位估计相邻像素在湖面的最大跨度。近处有波尖，远处只保留宽反光带。
    float footprint = max(length(dFdx(p)), length(dFdy(p)));
    float detail = 1.0 - smoothstep(.105, .49, footprint);
    float band = 1.0 - smoothstep(.48, 2.8, footprint);
    float swell = sin(dot(p, vec2(.109, -.085)) + lakeTime * .25);
    float wave = cos(dot(p, vec2(.057, .424)) + 2.7 * swell - lakeTime * .44);
    float ribbon = sin(dot(p, vec2(.13, .74)) + wave + .83 * broken + lakeTime * .56);
    float ripple = sin(p.x * 3.7 + p.y * 3.27 + broken * 2.5 + lakeTime);
    float surface = depth + .104 * broken * band + .078 * ripple * detail;
    float shore = 1.0 - smoothstep(.14, 3.9, surface);
    float facing = 0.0;
    if (light.intensity > 0.0 && dot(light.direction, light.direction) > 1e-8)
        facing = max(0.0, dot(reflect(-V, N), normalize(-light.direction)));
    // 保留原有湖底折射与天空反射。湖心深蓝，岸边由实际水深决定青绿色浅滩。
    vec3 painted = mix(water * vec3(.47, .82, .94), vec3(.065, .71, .54) + .19 * lit, shore * .84);
    painted += vec3(.013, .056, .054) * (swell + wave * band) * (.56 + .44 * shore);
    float shine = smoothstep(-.44, .78, swell + .55 * wave) * band;
    float streak = smoothstep(.59, 1.0, ribbon) * shine * (1.0 - smoothstep(.42, 1.65, footprint));
    painted += vec3(.115, .213, .22) * streak * (.34 + .44 * fresnel + facing * facing);
    float foam = 1.0 - smoothstep(.052, .293, surface);
    float wash = 1.0 - smoothstep(.04, .22, abs(surface - .51 - .09 * wave));
    painted = mix(painted, vec3(.66, 1.38, 1.24), .29 * wash * shine);
    float sparkle = smoothstep(.29, .98, ripple) * smoothstep(.26, 1.19, broken) * glint;
    painted = mix(painted, vec3(1.4, 1.85, 1.8), .74 * foam);
    painted += vec3(.53, .59, .63) * sparkle * (.72 + facing) * detail;
    return mix(natural, max(painted, vec3(0.0)), engineSceneStyle.x);
}
#endif
#endif
