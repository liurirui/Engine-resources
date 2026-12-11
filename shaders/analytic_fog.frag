#version 420 core

#include "analytic_fog.glsl"

layout(location = 0) out vec4 sceneFog;
layout(location = 1) out vec4 emissiveFog;
uniform sampler2D sceneDepth;
uniform mat4 inverseProjection;
uniform mat4 worldFromView;
uniform vec3 fogColor;
uniform float logEyeExtinction;
uniform float heightFalloff;
uniform float maxDistance;

void main() {
    float depth = texelFetch(sceneDepth, ivec2(gl_FragCoord.xy), 0).r;
    bool surface = depth < 1.0;
    vec2 ndc = 2.0 * gl_FragCoord.xy / vec2(textureSize(sceneDepth, 0)) - 1.0;
    vec4 viewPoint = inverseProjection * vec4(ndc, surface ? 2.0 * depth - 1.0 : 0.0, 1.0);
    vec3 viewRay = viewPoint.xyz / viewPoint.w;
    float distance = length(viewRay);
    float opacity = 0.0;
    if (distance > 0.0 && !isinf(distance)) {
        float worldDirectionY = clamp((mat3(worldFromView) * (viewRay / distance)).y, -1.0, 1.0);
        // 背景沿同一条射线一直积分到雾距上限。表面使用真实射程，包含离轴路径增长。
        opacity = analyticFogOpacity(surface ? min(distance, maxDistance) : maxDistance,
            worldDirectionY, logEyeExtinction, heightFalloff);
    }
    sceneFog = vec4(fogColor * opacity, opacity);
    emissiveFog = vec4(0.0, 0.0, 0.0, opacity);
}
