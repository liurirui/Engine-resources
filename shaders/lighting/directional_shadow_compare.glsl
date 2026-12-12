// 统一深度图的裁剪、图集取样和 PCF 比较。接收者提供自己的深度偏置与平面梯度。
float directionalShadowPcf(sampler2D depthMap, vec4 receiverClip, vec2 tileOrigin, float tileScale,
    float bias, int requestedRadius, vec2 depthGradient) {
    vec3 projCoords = receiverClip.xyz / receiverClip.w * .5 + .5;
    if (projCoords.z < 0.0 || projCoords.z > 1.0 || any(lessThan(projCoords.xy, vec2(0.0))) ||
        any(greaterThan(projCoords.xy, vec2(1.0)))) return 0.0;

    float shadow = 0.0;
    ivec2 extent = textureSize(depthMap, 0);
    vec2 texelSize = 1.0 / vec2(extent);
    vec2 atlasUV = tileOrigin + projCoords.xy * tileScale;
    ivec2 tileFirst = ivec2(tileOrigin * vec2(extent));
    ivec2 tileLast = tileFirst + ivec2(tileScale * vec2(extent)) - ivec2(1);
    ivec2 centerTexel = clamp(ivec2(floor(atlasUV * vec2(extent))), tileFirst, tileLast);
    int radius = clamp(requestedRadius, 0, 2);
    for (int x = -radius; x <= radius; ++x) {
        for (int y = -radius; y <= radius; ++y) {
            ivec2 tap = centerTexel + ivec2(x, y);
            // 级联不跨瓦片。独立深度图之外的采样沿用无阴影边界。
            if (tileScale < 1.0) {
                tap = clamp(tap, tileFirst, tileLast);
            } else if (any(lessThan(tap, tileFirst)) || any(greaterThan(tap, tileLast))) {
                continue;
            }
            // 接收深度与被读深度对应同一纹素中心。越过裁剪面的采样按无遮挡计入核。
            vec2 sampleCenter = (vec2(tap) + .5) * texelSize;
            float receiverDepth = projCoords.z + dot(depthGradient, (sampleCenter - atlasUV) / tileScale);
            if (receiverDepth < 0.0 || receiverDepth > 1.0) continue;
            float storedDepth = texelFetch(depthMap, tap, 0).r;
            shadow += receiverDepth - bias > storedDepth ? 1.0 : 0.0;
        }
    }
    int tapsAcross = 2 * radius + 1;
    return shadow / float(tapsAcross * tapsAcross);
}
