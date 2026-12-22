// 只调整 Lit 的直接光响应。输入已包含光源可见性、距离衰减和菲涅耳。
void applyIllustratedStyle(inout Lighting result, Surface surface, vec3 L, float lightWidth) {
    float cosine = max(dot(surface.normal, L), 0.0);
    float width = max(max(engineSceneStyle.y, .5 * lightWidth), .001);
    float lightBand = smoothstep(.19 - width, .19 + width, cosine);
    float brightBand = smoothstep(.72 - width, .72 + width, cosine);
    float painted = .52 * cosine + .29 * lightBand + .19 * brightBand;
    float response = painted * smoothstep(0.0, .14, cosine);
    vec3 sunny = vec3(1.12, 1.025, .89) * response / max(cosine, .001);
    result.diffuse *= mix(vec3(1.0), sunny, engineSceneStyle.x);
    result.specular *= 1.0 - engineSceneStyle.x * .65 * (1.0 - surface.metalness) * surface.roughness;
}

#ifdef MATERIAL_TERRAIN_DETAIL
// 世界坐标单位为米。用相邻格点的平滑插值打散色块，像素足迹超过格距时回归平均值。
float terrainWash(vec2 p, float footprint) {
    vec2 t = fract(p);
    t = t*t*(3.0 - 2.0*t);
    vec2 cell = mod(floor(p), 289.0);
    vec4 seed = mod(cell.x + vec4(0.0, 1.0, 0.0, 1.0), 289.0);
    seed = mod((34.0 * seed + 1.0) * seed, 289.0);
    seed = mod(seed + cell.y + vec4(0.0, 0.0, 1.0, 1.0), 289.0);
    vec4 value = fract(mod((34.0 * seed + 1.0) * seed, 289.0) / 41.0);
    float wash = mix(mix(value.x, value.y, t.x), mix(value.z, value.w, t.x), t.y);
    return (wash - .5) * (1.0 - smoothstep(.36, 1.2, footprint));
}

vec3 terrainTint(vec3 base, vec3 p, vec3 normal, float footprint) {
    float upward = smoothstep(.28, .86, normal.y);
    float grass = upward * smoothstep(.01, .12, base.g - max(base.r, base.b));
    // 草坡以平面色斑为主，崖壁按高度叠加倾斜岩层，使用同一低频扰动连接两者。
    vec2 plane = p.xz + p.y * vec2(.29, -.37);
    float broad = terrainWash(plane * .117, footprint * .14);
    float fleck = terrainWash(plane * .74 + 3.6 * broad, footprint * 1.15);
    float brush = terrainWash(plane * 2.9 + fleck, footprint * 3.6);
    float sunlit = smoothstep(-.19, .27, broad + .61 * fleck + .31 * brush);
    vec3 meadow = mix(vec3(.61, .81, 1.12), vec3(1.23, 1.09, .76), sunlit);
    float strata = terrainWash(vec2(dot(p.xz, vec2(.06, -.09)), p.y * .93 + broad), footprint);
    vec3 rock = vec3(1.0 + .34 * broad + .23 * fleck + .39 * strata);
    rock *= mix(vec3(.82, .94, 1.09), vec3(1.05, 1.01, .96), upward);
    return mix(rock, meadow, grass);
}
#endif

#ifdef MATERIAL_FOLIAGE_LIGHTING
// 共用图集里树干和枝条保留原光照。绿色占比只控制包裹漫反射和朝向日光时的透亮边缘。
vec3 foliageLight(vec3 base, vec3 N, vec3 V, vec3 L) {
    float leaves = smoothstep(.015, .115, base.g - max(base.r, base.b));
    float nl = dot(N, L);
    float wrap = max((nl + .55) / 1.55, 0.0) - max(nl, 0.0);
    float through = pow(max(0.0, dot(-V, L)), 4.0) * max(-nl, 0.0);
    return leaves * base * vec3(1.48, 1.02, .48) * (.31 * wrap + .48 * through);
}
#endif
