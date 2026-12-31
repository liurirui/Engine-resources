uniform float outdoorOvercast;

// 在视线球面上取三维值噪声，绕过方位角接缝和天顶奇点。
vec4 cloudCorners(ivec3 cell) {
    uvec4 h = uint(cell.x) + uint(cell.y) * 131u + uint(cell.z) * 1733u + uvec4(0, 1, 131, 132);
    h = (h ^ (h >> 16u)) * 0x7feb352du;
    h = (h ^ (h >> 15u)) * 0x846ca68bu;
    return vec4(h ^ (h >> 16u)) * (1.0 / 4294967296.0);
}

float cloudNoise(vec3 p) {
    ivec3 cell = ivec3(floor(p));
    vec3 t = smoothstep(vec3(0.0), vec3(1.0), fract(p));
    vec4 corners = mix(cloudCorners(cell), cloudCorners(cell + ivec3(0, 0, 1)), t.z);
    vec2 rows = mix(corners.xz, corners.yw, t.x);
    return mix(rows.x, rows.y, t.y);
}

// 低频决定云团分布，第二层在云缘形成圆润的起伏。
float cloudMass(vec3 p) {
    return .57 * cloudNoise(p) + .26 * cloudNoise(p * 2.21 + vec3(5.2, 3.1, .4));
}

#ifdef MATERIAL_OUTDOOR_SKY
vec3 cloudSky(vec3 sky, vec3 ray, vec3 sunDir, float warmth, float style) {
    vec3 p = ray * vec3(4.68, 7.74, 4.68) + vec3(.7, .57, 3.4);
    float mass = cloudMass(p);
    float detail = .106 * cloudNoise(p * 4.61) + .052 * cloudNoise(p * 10.23)
                 + .026 * cloudNoise(p * 22.1) + .012 * cloudNoise(p * 47.3);
    float base = smoothstep(.01, .081, ray.y);
    float top = smoothstep(.15, .68, ray.y);
    float density = mass + detail - (.51 + .201 * top + .289 * (1.0 - base));
    float edge = max(mix(.046, .012, style), .65 * fwidth(density));
    float coverage = smoothstep(-edge, edge, density) * base;

    // 沿太阳方向比较两处密度，近似云冠的亮边和背光面的冷色。
    float relief = mass - cloudMass(p + sunDir * .54);
    float lightness = smoothstep(-.073, .214, .58 * relief + .128 * top + detail - .117);
    vec3 color = mix(vec3(.29, .574, 1.09), vec3(1.95, 2.22, 2.73), lightness);
    color += vec3(.62, .39, .19) * warmth * lightness;
    return mix(sky, color, coverage);
}
#endif

// 阴云罩层对天空和湖面使用相同的球面坐标，低频形成云底，细节只调制中高空。
vec3 applyCloudCover(vec3 clear, vec3 ray) {
    if (outdoorOvercast <= 0.0) return clear;
    vec3 p = ray * vec3(5.4, 8.6, 5.4);
    float height = smoothstep(0.0, .42, ray.y);
    float cloud = cloudMass(p) + .11 * cloudNoise(p * 4.6) + .043 * cloudNoise(p * 9.1);
    float density = smoothstep(.21, .82, cloud) * (.46 + .54 * height);
    vec3 overcast = mix(vec3(.56, .67, .78), vec3(.09, .135, .22), density);
    return mix(clear, overcast, clamp(outdoorOvercast, 0.0, 1.0));
}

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
        return applyCloudCover(environment + light.color * light.intensity * smoothstep(.99996, .99999, toward), ray);
    }
#endif
    float warmth = toward * toward * smoothstep(0.0, 2.0, light.intensity);
    // 保留地平线的亮雾，天顶渐变一直延伸到正上方。反射方向也使用这层底色。
    float altitude = clamp(ray.y, 0.0, 1.0);
    vec3 clearSky = mix(vec3(.76, 1.52, 2.08), vec3(.036, .43, 1.20),
                        smoothstep(-.095, .31, altitude));
    clearSky = mix(clearSky, vec3(.025, .14, .57), smoothstep(.12, .97, altitude));
    clearSky += vec3(.23, .16, .06) * warmth;
    sky = mix(sky, clearSky, style);
#ifdef MATERIAL_OUTDOOR_SKY
    sky = cloudSky(sky, ray, sunDir, warmth, style);
#endif
    if (light.intensity > 0.0 && dot(light.direction, light.direction) > 1e-8) {
        float sun = toward;
        float disk = smoothstep(.99965, .99978, sun);
        sky += light.color * light.intensity * (.24 * pow(sun, 18.0) + .4 * pow(sun, 230.0) + 3.5 * disk);
    }
    return applyCloudCover(sky, ray);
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

// 屏幕空间拿不到画面外的湖床。偏移超过到边界距离的一半后连续压缩，
// 保持折射方向，采样点单调趋近边界，避免越界时突然跳回未折射的湖底。
vec2 lakeRefractionUV(vec2 origin, vec2 projected) {
    vec2 offset = projected - origin;
    vec2 remaining = mix(origin, 1.0 - origin, greaterThan(offset, vec2(0.0)));
    vec2 fraction = abs(offset) / remaining;
    float ratio = max(fraction.x, fraction.y);
    // 沿射线的相对距离 r 在前半程不变，后半程为 1 - 1/(4r)，交界处斜率也连续。
    float t = .5 / max(.5, ratio);
    return origin + offset * (t * (2.0 - t));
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
