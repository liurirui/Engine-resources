#version 330 core

uniform sampler2D sourceImage;
uniform int finalLevel;
layout(location = 0) out vec4 meterOutput;

vec2 readContribution(ivec2 pixel) {
    vec4 value = texelFetch(sourceImage, pixel, 0);
#ifdef ENGINE_METER_FIRST_LEVEL
    vec3 rgb = max(value.rgb, vec3(0.0));
    float luminance = dot(rgb, vec3(0.2126, 0.7152, 0.0722));
    float low = exp2(ENGINE_METER_MIN_LOG);
    if (isnan(luminance)) luminance = low;
    return vec2(log2(clamp(luminance, low, exp2(ENGINE_METER_MAX_LOG))), 1.0);
#else
    return value.rg;
#endif
}

void main() {
    ivec2 first = ivec2(gl_FragCoord.xy) * 2;
    ivec2 extent = textureSize(sourceImage, 0);
    vec2 sumAndCount = vec2(0.0);
    for (int y = 0; y < 2; ++y) {
        for (int x = 0; x < 2; ++x) {
            ivec2 pixel = first + ivec2(x, y);
            if (all(lessThan(pixel, extent))) sumAndCount += readContribution(pixel);
        }
    }
    // 传递总和与实际像素数，奇数尺寸的边缘不会被重复计入。
    if (finalLevel == 0) {
        meterOutput = vec4(sumAndCount, 0.0, 1.0);
        return;
    }
    float meanLog = sumAndCount.y == 0.0 ? ENGINE_METER_MIN_LOG : sumAndCount.x / sumAndCount.y;
    meterOutput = vec4(meanLog, sumAndCount.y, ENGINE_METER_MID_GRAY / exp2(meanLog), sumAndCount.y > 0.0 ? 1.0 : 0.0);
}
