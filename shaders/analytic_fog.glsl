float fogOpacityFromOpticalDepth(float opticalDepth) {
    return opticalDepth < .001 ? opticalDepth * (1.0 - .5 * opticalDepth) : 1.0 - exp(-opticalDepth);
}

// 射线长度以 m 计，沿世界 Y 的分量取自归一化方向。
float analyticFogOpacity(float distance, float directionY, float logEyeExtinction, float heightFalloff) {
    if (distance <= 0.0) return 0.0;
    float exponentChange = -heightFalloff * (directionY * distance);
    float exponentSpan = abs(exponentChange);
    // 从密度较大的端点提取指数。近水平时按 (1-exp(-x))/x 的级数取连续极限。
    float logAverageFactor = exponentSpan < .001
        ? log(1.0 - .5 * exponentSpan + exponentSpan * exponentSpan / 6.0)
        : log(1.0 - exp(-exponentSpan)) - log(exponentSpan);
    float logOpticalDepth = logEyeExtinction + max(exponentChange, 0.0) + log(distance) + logAverageFactor;
    // 光学厚度超过 100 时透射在颜色精度下已为零。
    float opticalDepth = exp(min(logOpticalDepth, log(100.0)));
    return fogOpacityFromOpticalDepth(opticalDepth);
}
