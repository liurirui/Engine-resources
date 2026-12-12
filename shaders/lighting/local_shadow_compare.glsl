// 点光面序与 CPU 图集 +X、-X、+Y、-Y、+Z、-Z 一致。
int pointShadowFace(vec3 fromLight) {
    vec3 absoluteDirection = abs(fromLight);
    if (absoluteDirection.x >= max(absoluteDirection.y, absoluteDirection.z)) return fromLight.x >= 0.0 ? 0 : 1;
    if (absoluteDirection.y >= absoluteDirection.z) return fromLight.y >= 0.0 ? 2 : 3;
    return fromLight.z >= 0.0 ? 4 : 5;
}

// 返回 [0,1] 遮挡率。无接收平面的体素传入零法线，按格中心比较统一深度。
float localShadowOcclusion(sampler2D atlas, int columns, int tile, mat4 clipFromWorld, float depthScale,
    vec3 worldPosition, vec3 fromLight, vec3 receiverNormal) {
    vec4 clip = clipFromWorld * vec4(worldPosition, 1.0);
    if (clip.w <= 0.0) return 0.0;
    vec3 projected = clip.xyz / clip.w * .5 + .5;
    if (any(lessThan(projected, vec3(0.0))) || any(greaterThan(projected, vec3(1.0)))) return 0.0;

    ivec2 size = textureSize(atlas, 0) / columns;
    ivec2 first = ivec2(tile % columns, tile / columns) * size;
    ivec2 last = first + size - ivec2(1);
    ivec2 center = clamp(first + ivec2(floor(projected.xy * vec2(size))), first, last);
    vec3 clipX = vec3(clipFromWorld[0].x, clipFromWorld[1].x, clipFromWorld[2].x);
    vec3 clipY = vec3(clipFromWorld[0].y, clipFromWorld[1].y, clipFromWorld[2].y);
    vec2 focal = vec2(length(clipX), length(clipY));
    if (any(lessThanEqual(focal, vec2(0.0))) || depthScale <= 0.0) return 0.0;

    float planeDistance = dot(receiverNormal, fromLight);
    vec2 depthGradient = vec2(0.0);
    if (abs(planeDistance) > .05 * length(fromLight)) {
        // 透视深度为 A-B/视距。平面与各纹素射线相交后，倒数视距随瓦片 UV 线性变化。
        depthGradient = -2.0 * depthScale / planeDistance *
            vec2(dot(receiverNormal, clipX), dot(receiverNormal, clipY)) / (focal * focal);
    }
    // 将四分之一纹素从光源视空间换算成比较深度。透视深度的导数为 B/视距²。
    vec2 samplesPerViewUnit = vec2(size) * focal;
    float viewBias = .5 * clip.w / min(samplesPerViewUnit.x, samplesPerViewUnit.y);
    float bias = depthScale * viewBias / (clip.w * clip.w);
    float occluded = 0.0;
    for (int y = -1; y <= 1; ++y) {
        for (int x = -1; x <= 1; ++x) {
            ivec2 tap = clamp(center + ivec2(x, y), first, last);
            vec2 sampleCenter = (vec2(tap - first) + .5) / vec2(size);
            float receiverDepth = projected.z + dot(depthGradient, sampleCenter - projected.xy);
            if (receiverDepth < 0.0 || receiverDepth > 1.0) continue;
            float storedDepth = texelFetch(atlas, tap, 0).r;
            occluded += receiverDepth - bias > storedDepth ? 1.0 : 0.0;
        }
    }
    return occluded / 9.0;
}
