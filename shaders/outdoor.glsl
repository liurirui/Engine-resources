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
    float elevation = smoothstep(-.035, .38, ray.y);
    vec3 clearSky = mix(vec3(.56, 1.4, 2.12), vec3(.027, .328, 1.02), sqrt(elevation));
#ifdef MATERIAL_OUTDOOR_SKY
    // 把方向投影到倾斜的噪声平面。低频控制云团轮廓，高频打散边缘。
    vec2 uv = vec2(ray.x * 4.7 - ray.z * 3.6, ray.y * 7.45 + ray.x * 1.35 + ray.z);
    float shape = .58 * cloudField(uv) + .26 * cloudField(uv*2.25) + .11 * cloudField(uv*5.0) +
        .05 * cloudField(uv*10.0);
    float top = smoothstep(.08, .39, ray.y);
    float cloud = shape + .067 - .24 * top + .036 * cloudField(uv * 21.0);
    vec3 lightEdge = mix(vec3(.56, .87, 1.36), vec3(2.67, 2.91, 3.13),
        smoothstep(.44, .665, shape + .078*top));
    sky = mix(sky, lightEdge, smoothstep(.014, .094, ray.y) * smoothstep(.56, .586, cloud));
    if (style > 0.0) {
        // 两个方向平面的噪声打散重复形状。低层云沿地平线拉长，上沿用较小的云团提亮。
        vec2 q = vec2(ray.z * 5.1 + ray.x * 3.2, ray.y * 13.3 - ray.x * 1.6);
        float detail = .55 * cloudField(q * 1.9) + .30 * cloudField(uv * 7.3) + .15 * cloudField(q * 8.4);
        float mass = .7 * shape + .3 * detail + .094 - .264 * elevation;
        float cover = smoothstep(.503, .622, mass) * smoothstep(.025, .107, ray.y);
        float shaft = cloudField(uv * 3.1 + vec2(0.0, .32));
        float glow = smoothstep(.39, .84, .37 * detail + .62 * elevation + .27 * shaft);
        vec3 cumulus = mix(vec3(.64, 1.01, 1.65), vec3(2.38, 2.53, 2.8), glow);
        cumulus += vec3(.46, .42, .28) * smoothstep(.44, .63, detail) * smoothstep(.57, .66, mass);
        clearSky = mix(clearSky, cumulus, cover);
    }
#endif
    sky = mix(sky, clearSky, style);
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
    // 浅滩跟随真实水底。远处波纹小于像素时渐隐，避免亮线在相机移动时闪动。
    float footprint = max(length(dFdx(p)), length(dFdy(p)));
    float detail = 1.0 - smoothstep(.14, .86, footprint);
    float ripple = sin(p.x * 3.7 + p.y * 3.27 + broken * 2.5 + lakeTime);
    float shore = 1.0 - smoothstep(0.0, 3.4, depth + .13 * ripple * detail);
    vec3 painted = mix(water * vec3(.55, .94, .92), vec3(.11, .78, .63) + .18 * lit, shore * .78);
    float foam = 1.0 - smoothstep(.06, .36, depth + .11 * broken + .07 * ripple * detail);
    float sparkle = smoothstep(.32, 1.0, ripple) * smoothstep(.3, 1.2, broken) * glint;
    return mix(natural, mix(painted, vec3(1.4, 1.85, 1.8), .74 * foam) + .56 * sparkle * detail, engineSceneStyle.x);
}
#endif
