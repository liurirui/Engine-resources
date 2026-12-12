#version 420 core
#include "post_dof_depth.glsl"
uniform sampler2D sceneColor;
uniform vec2 fullExtent;
layout(location = 0) out vec4 nearLayer;
layout(location = 1) out vec4 farLayer;
layout(location = 2) out vec4 layerDepth;

void main() {
    ivec2 base = ivec2(gl_FragCoord.xy) * 2;
    vec3 colors[4];
    vec2 depths[4];
    float nearZ = 65504.0;
    float farZ = 0.0;
    float sampleCount = 0.0;
    for (int i = 0; i < 4; ++i) {
        ivec2 pixel = base + ivec2(i & 1, i >> 1);
        depths[i] = vec2(0.0);
        if (any(greaterThanEqual(pixel, ivec2(fullExtent)))) continue;
        sampleCount += 1.0;
        vec2 uv = (vec2(pixel) + .5) / fullExtent;
        colors[i] = texture(sceneColor, uv).rgb;
        depths[i] = depthAndCoc(uv);
        if (depths[i].y < -.5) nearZ = min(nearZ, depths[i].x);
        if (depths[i].y > .5) farZ = max(farZ, depths[i].x);
    }
    vec3 nearSum = vec3(0.0);
    vec3 farSum = vec3(0.0);
    vec2 numbers = vec2(0.0);
    vec2 radius = vec2(0.0);
    for (int i = 0; i < 4; ++i) {
        vec2 sampleDepth = depths[i];
        // 每个半分辨率像素保留最近的近层和最远的远层，避免前景颜色污染远层。
        if (sampleDepth.y < -.5 && abs(sampleDepth.x - nearZ) <= depthTolerance(nearZ)) {
            nearSum += colors[i];
            radius.x = max(radius.x, -sampleDepth.y);
            numbers.x += 1.0;
        }
        if (sampleDepth.y > .5 && abs(sampleDepth.x - farZ) <= depthTolerance(farZ)) {
            farSum += colors[i];
            radius.y = max(radius.y, sampleDepth.y);
            numbers.y += 1.0;
        }
    }
    nearLayer = vec4(nearSum / max(numbers.x, 1.0), radius.x);
    farLayer = vec4(farSum / max(numbers.y, 1.0), radius.y);
    // 奇数尺寸最后一格没有完整的四个样本，覆盖率按实际采到的像素计算。
    layerDepth = vec4(nearZ, farZ, numbers.x / max(sampleCount, 1.0), 0.0);
}
