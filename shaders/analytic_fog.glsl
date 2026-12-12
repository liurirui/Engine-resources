vec3 fogRayFromRaster(mat4 inverseProjection, vec2 raster, uvec2 sceneExtent) {
    vec2 ndc = 2.0 * raster / vec2(sceneExtent) - 1.0;
    vec4 view = inverseProjection * vec4(ndc, 0.0, 1.0);
    return view.xyz / -view.z;
}

float fogOpacityFromOpticalDepth(float opticalDepth) {
    return opticalDepth < .001 ? opticalDepth * (1.0 - .5 * opticalDepth) : 1.0 - exp(-opticalDepth);
}

// 射线长度以 m 计，沿世界 Y 的分量取自归一化方向。
float analyticFogOpticalDepth(float distance, float directionY, float logEyeExtinction, float heightFalloff) {
    if (distance <= 0.0) return 0.0;
    float exponentChange = -heightFalloff * (directionY * distance);
    float exponentSpan = abs(exponentChange);
    // 从密度较大的端点提取指数。近水平时按 (1-exp(-x))/x 的级数取连续极限。
    float logAverageFactor = exponentSpan < .001
        ? log(1.0 - .5 * exponentSpan + exponentSpan * exponentSpan / 6.0)
        : log(1.0 - exp(-exponentSpan)) - log(exponentSpan);
    float logOpticalDepth = logEyeExtinction + max(exponentChange, 0.0) + log(distance) + logAverageFactor;
    // 厚度 240 已足以将浮点 HDR 上限衰减到可表示范围以下。
    return exp(min(logOpticalDepth, log(240.0)));
}

float analyticFogOpacity(float distance, float directionY, float logEyeExtinction, float heightFalloff) {
    return fogOpacityFromOpticalDepth(analyticFogOpticalDepth(distance, directionY, logEyeExtinction, heightFalloff));
}
