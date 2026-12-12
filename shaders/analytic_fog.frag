#version 420 core

layout(location = 0) out vec4 sceneFog;
layout(location = 1) out vec4 emissiveFog;
uniform sampler2D sceneDepth;
uniform mat4 inverseProjection;
uniform float maxDistance;

#ifdef ENGINE_FROXEL_FOG
#include "froxel_fog_depth.glsl"
uniform sampler3D integratedFog;
uniform sampler3D fogMedium;
uniform float nearDistance;
uniform int tileSize;
uniform bool interpolateIntegratedFog;

vec4 sampleIntegratedFog(ivec2 pixel, float viewDepth) {
    int levels = textureSize(integratedFog, 0).z;
    ivec2 xy = pixel / tileSize;
    vec3 columnRay = fogRayPerViewDepth(inverseProjection, uvec2(xy), uvec2(textureSize(sceneDepth, 0)), uint(tileSize));
    float lengthPerDepth = length(columnRay);
    float rayLimit = maxDistance / lengthPerDepth;
    if (viewDepth >= rayLimit) return texelFetch(integratedFog, ivec3(xy, levels - 1), 0);
    float position = log(max(viewDepth, nearDistance) / nearDistance) / log(maxDistance / nearDistance);
    int boundary = clamp(int(ceil(position * float(levels))), 1, levels);
    vec4 start = boundary == 1 ? vec4(0.0, 0.0, 0.0, 1.0) : texelFetch(integratedFog, ivec3(xy, boundary - 2), 0);
    vec4 medium = texelFetch(fogMedium, ivec3(xy, boundary - 1), 0);
    float startDepth = fogSegmentStart(boundary - 1, levels, nearDistance, maxDistance);
    float endDepth = min(rayLimit, fogSliceFar(boundary, levels, nearDistance, maxDistance));
    float distance = (clamp(viewDepth, startDepth, endDepth) - startDepth) * lengthPerDepth;
    // 以上一层累计结果为起点，按实际消光积分段内距离。段末的半精度透射可以下溢为零。
    float opticalDepth = medium.a * distance;
    float opacity = fogOpacityFromOpticalDepth(opticalDepth);
    vec3 scattering = start.rgb + start.a * medium.rgb * opacity;
    if (interpolateIntegratedFog) {
        // 历史只过滤源项。用本段消光分配两端已积分的散射量，不依赖采样历史图像或段末透射。
        float totalOpticalDepth = medium.a * (endDepth - startDepth) * lengthPerDepth;
        if (totalOpticalDepth > 0.0) {
            float ratio = clamp(opacity / fogOpacityFromOpticalDepth(totalOpticalDepth), 0.0, 1.0);
            vec3 endScattering = texelFetch(integratedFog, ivec3(xy, boundary - 1), 0).rgb;
            scattering = mix(start.rgb, endScattering, ratio);
        }
    }
    return vec4(scattering, start.a * exp(-opticalDepth));
}
#else
#include "analytic_fog.glsl"
uniform mat4 worldFromView;
uniform vec3 fogColor;
uniform float logEyeExtinction;
uniform float heightFalloff;
#endif

void main() {
    float depth = texelFetch(sceneDepth, ivec2(gl_FragCoord.xy), 0).r;
    bool surface = depth < 1.0;
    vec2 ndc = 2.0 * gl_FragCoord.xy / vec2(textureSize(sceneDepth, 0)) - 1.0;
    vec4 viewPoint = inverseProjection * vec4(ndc, surface ? 2.0 * depth - 1.0 : 0.0, 1.0);
    vec3 viewRay = viewPoint.xyz / viewPoint.w;
#ifdef ENGINE_FROXEL_FOG
    float viewDepth = surface ? clamp(-viewRay.z, 0.0, maxDistance) : maxDistance;
    vec4 integrated = sampleIntegratedFog(ivec2(gl_FragCoord.xy), viewDepth);
    float opacity = 1.0 - integrated.a;
    sceneFog = vec4(integrated.rgb, opacity);
#else
    float distance = length(viewRay);
    float opacity = 0.0;
    if (distance > 0.0 && !isinf(distance)) {
        float worldDirectionY = clamp((mat3(worldFromView) * (viewRay / distance)).y, -1.0, 1.0);
        // 背景沿同一条射线一直积分到雾距上限。表面使用真实射程，包含离轴路径增长。
        opacity = analyticFogOpacity(surface ? min(distance, maxDistance) : maxDistance,
            worldDirectionY, logEyeExtinction, heightFalloff);
    }
    sceneFog = vec4(fogColor * opacity, opacity);
#endif
    emissiveFog = vec4(0.0, 0.0, 0.0, opacity);
}
