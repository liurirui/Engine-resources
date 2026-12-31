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
    float outdoorOvercast = engineViewEnvironment.y;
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
