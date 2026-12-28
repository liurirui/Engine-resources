float pcfWeight(int offset, int radius, float fraction) {
    if (radius == 0) return 1.0;
    if (offset == -radius) return 1.0 - fraction;
    if (offset == radius + 1) return fraction;
    return 1.0;
}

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
    int radius = clamp(requestedRadius, 0, 2);
    // 硬边只比较最近的一个纹素。PCF 在相邻两个等宽窗口之间插值，
    // 内部重合的采样权重仍为 1，每轴只需多读一个边界纹素。
    vec2 position = atlasUV * vec2(extent) - (radius > 0 ? 0.5 : 0.0);
    ivec2 centerTexel = ivec2(floor(position));
    if (radius == 0) centerTexel = clamp(centerTexel, tileFirst, tileLast);
    vec2 fraction = fract(position);
    int last = radius > 0 ? radius + 1 : 0;
    for (int x = -radius; x <= last; ++x) {
        float weightX = pcfWeight(x, radius, fraction.x);
        for (int y = -radius; y <= last; ++y) {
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
            float weight = weightX * pcfWeight(y, radius, fraction.y);
            shadow += receiverDepth - bias > storedDepth ? weight : 0.0;
        }
    }
    int tapsAcross = 2 * radius + 1;
    return shadow / float(tapsAcross * tapsAcross);
}
