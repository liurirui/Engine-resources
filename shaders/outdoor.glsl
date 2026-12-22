#ifdef MATERIAL_OUTDOOR_SKY
// 按视线方向取样以消除相机平移的影响。
float cloudField(vec2 uv) {
    vec2 cell = floor(uv);
    vec2 t = fract(uv);
    t = t*t*(3.0 - 2.0*t);
    vec4 seed = dot(cell, vec2(17.0, 131.0)) + vec4(0, 17, 131, 148);
    vec4 n = fract(sin(seed) * 11571.17);
    return mix(mix(n.x, n.y, t.x), mix(n.z, n.w, t.x), t.y);
}
#endif

// 方向从观察点指向天空。线性 HDR 太阳的颜色、强度与场景方向光相同。
vec3 outdoorSky(vec3 ray) {
    vec3 sky = mix(vec3(.56, 1.15, 1.62), vec3(.011, .275, .816), sqrt(clamp(ray.y*2.6, 0.0, 1.0)));
    float style = engineSceneStyle.x;
    vec3 sunDir = vec3(0.0);
    if (light.intensity > 0.0 && dot(light.direction, light.direction) > 1e-8)
        sunDir = normalize(-light.direction);
    float toward = max(dot(ray, sunDir), 0.0);
#ifdef MATERIAL_OUTDOOR_IBL
    // 天空和镜面反射共用同一张线性环境图。太阳直射由方向光提供。
    if (hasIBL) {
        vec3 environment = textureLod(prefilterMap, ray, 0.0).rgb * iblIntensity;
        return environment + light.color * light.intensity * smoothstep(.99996, .99999, toward);
    }
#endif
    float warmth = toward * toward * smoothstep(0.0, 2.0, light.intensity);
    // 保留地平线的亮雾，天顶渐变一直延伸到正上方。反射方向也使用这层底色。
    float altitude = clamp(ray.y, 0.0, 1.0);
    vec3 clearSky = mix(vec3(.76, 1.52, 2.08), vec3(.036, .43, 1.20),
                        smoothstep(-.095, .31, altitude));
    clearSky = mix(clearSky, vec3(.025, .14, .57), smoothstep(.12, .97, altitude));
    clearSky += vec3(.23, .16, .06) * warmth;
#ifdef MATERIAL_OUTDOOR_SKY
    if (style < 1.0) {
        // 把方向投影到倾斜的噪声平面。低频控制云团轮廓，高频打散边缘。
        vec2 uv = vec2(ray.x * 4.7 - ray.z * 3.6, ray.y * 7.45 + ray.x * 1.35 + ray.z);
        float shape = .58 * cloudField(uv) + .26 * cloudField(uv*2.25) + .11 * cloudField(uv*5.0) +
            .05 * cloudField(uv*10.0);
        float top = smoothstep(.08, .39, ray.y);
        float cloud = shape + .067 - .24 * top + .036 * cloudField(uv * 21.0);
        vec3 lightEdge = mix(vec3(.56, .87, 1.36), vec3(2.67, 2.91, 3.13),
            smoothstep(.44, .665, shape + .078*top));
        sky = mix(sky, lightEdge, smoothstep(.014, .094, ray.y) * smoothstep(.56, .586, cloud));
    }
    if (style > 0.0 && ray.y > .005 && ray.y < .62) {
        // 将水平视角分成首尾相接的十六段。云团是扁球的并集，按相邻三段求值，
        // 让云顶圆弧跨过分段边界。方向噪声只扰动边缘，不参与云团高度的缩放。
        float turn = atan(ray.z, ray.x) * (16.0 / 6.2831853);
        vec2 q = vec2(ray.x * 13.1 - ray.z * 9.4, ray.y * 18.0 + ray.z * 5.1);
        float wisp = cloudField(q) - .5;
        float detail = cloudField(q * 3.2) - .5;
        float edge = .17 * wisp + .068 * detail + .03 * (cloudField(q * 7.9) - .5);
        float density = -1.0;
        float highlight = 0.0;
        for (int i = -1; i <= 1; ++i) {
            float cell = mod(floor(turn) + float(i), 16.0);
            vec3 seed = fract(sin(cell * vec3(17.9, 41.7, 9.3) + vec3(.72, 1.67, 5.5)) * 5741.13);
            float scale = .46 + .54 * seed.x;
            float y = ray.y - (.045 + .093 * seed.y);
            vec2 local = vec2(fract(turn) - float(i) - .5, y * 2.55) / scale;
            // 宽底、主云冠及两侧小云冠。小云冠彼此覆盖，云底保留蓝灰色。
            float base = length((local - vec2(.0, .018)) * vec2(.67, 3.3)) - .43;
            float center = length(local - vec2(.12 - .24 * seed.z, .17)) - (.23 + .14 * seed.z);
            float left = length(local - vec2(-.292, .102)) - .219;
            float right = length(local - vec2(.31, .074)) - .182;
            float cloud = edge - min(min(base, center), min(left, right));
            density = max(density, cloud);
            float side = dot(sunDir.xz, vec2(-ray.z, ray.x));
            float lit = local.y + .24 * local.x * side + edge + .084 * wisp;
            highlight = max(highlight, smoothstep(-.024, .034, cloud) * smoothstep(.03, .33, lit));
        }
        float coverage = smoothstep(-.025, .032, density) * smoothstep(.01, .108, ray.y);
        vec3 cloudColor = mix(vec3(.44, .84, 1.42), vec3(2.42, 2.6, 2.73), highlight);
        cloudColor += vec3(.57, .37, .14) * warmth * highlight;
        clearSky = mix(clearSky, cloudColor, coverage);
    }
#endif
    sky = mix(sky, clearSky, style);
    if (light.intensity > 0.0 && dot(light.direction, light.direction) > 1e-8) {
        float sun = toward;
        float disk = smoothstep(.99965, .99978, sun);
        sky += light.color * light.intensity * (.24 * pow(sun, 18.0) + .4 * pow(sun, 230.0) + 3.5 * disk);
    }
    return sky;
}

#ifdef MATERIAL_LAKE
uniform float lakeTime;

#ifdef MATERIAL_OUTDOOR_IBL
// 只叠加水面斜率，不移动顶点。波矢单位为弧度/米，深水重力波满足 ω² = g|k|。
vec2 waveSlope(vec2 p, float footprint, vec2 k, float steepness) {
    float frequency = length(k);
    float phase = dot(k, p) - sqrt(9.81 * frequency) * lakeTime;
    float weight = 1.0 - smoothstep(1.2, 3.14, frequency * footprint);
    return k * (steepness * weight * cos(phase) / frequency);
}
#endif

// 每个波分量独立按像素足迹衰减。
vec3 lakeNormal(vec3 position) {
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
