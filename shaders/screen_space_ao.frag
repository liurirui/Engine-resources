#version 420 core

layout(location = 0) out float visibility;
#include "screen_space_ao_surface.glsl"

#ifdef ENGINE_AO_BILATERAL
uniform sampler2D halfOcclusion;
#endif

#ifndef ENGINE_AO_BILATERAL
float hemisphereVisibility(ivec2 halfPixel, ivec2 extent) {
    ivec2 centerPixel = guidePixel(halfPixel, extent);
    float depth = fullDepth(centerPixel);
    vec4 surface = texelFetch(normalRoughness, centerPixel, 0);
    if (depth >= 1.0 || surface.a < .5) return 1.0;
    vec3 center = viewPosition(centerPixel, depth, extent);
    vec3 normal = geometryNormal(centerPixel, center, extent);
    if (dot(normal, normal) < .5) return 1.0;
    vec2 focalPixels = .5 * abs(vec2(projection[0][0], projection[1][1])) * vec2(extent);
    vec2 reach = focalPixels * radius / max(-center.z, .001);
    const int directions = 8;
    const int distances = 3;
    const float angleStep = 6.28318530718 / float(directions);
    float phase = .25 * float((halfPixel.x + halfPixel.y * 2) & 3);
    float obscurance = 0.0;
    for (int direction = 0; direction < directions; ++direction) {
        float angle = (float(direction) + phase) * angleStep;
        vec2 stepPixels = reach * vec2(cos(angle), sin(angle)) / float(distances);
        ivec2 previous = centerPixel;
        for (int step = 1; step <= distances; ++step) {
            ivec2 tap = centerPixel + ivec2(round(stepPixels * float(step)));
            if (any(lessThan(tap, ivec2(0))) || any(greaterThanEqual(tap, extent)) || all(equal(tap, previous))) continue;
            previous = tap;
            float tapDepth = fullDepth(tap);
            if (tapDepth >= 1.0) continue;
            vec3 delta = viewPosition(tap, tapDepth, extent) - center;
            float distance = length(delta);
            if (distance < .001 || distance >= radius) continue;
            // 只累计几何平面上方的样本，角度余量吸收深度量化造成的平面误差。
            float cosine = max(dot(normal, delta) / distance - .08, 0.0);
            obscurance += cosine * (1.0 - smoothstep(0.0, radius, distance));
        }
    }
    return clamp(1.0 - strength * obscurance / float(directions * distances), 0.0, 1.0);
}
#else
float bilateralVisibility(ivec2 centerPixel, ivec2 extent) {
    float depth = fullDepth(centerPixel);
    vec4 surface = texelFetch(normalRoughness, centerPixel, 0);
    if (depth >= 1.0 || surface.a < .5) return 1.0;
    vec3 center = viewPosition(centerPixel, depth, extent);
    vec3 normal = viewNormal(surface.rg);
    float depthTolerance = max(.025, radius * .12 - center.z * .01);
    vec2 halfPoint = (vec2(centerPixel) + .5) * .5 - .5;
    ivec2 first = ivec2(floor(halfPoint));
    ivec2 last = textureSize(halfOcclusion, 0) - 1;
    vec2 fraction = fract(halfPoint);
    float weighted = 0.0;
    float total = 0.0;
    for (int y = 0; y < 2; ++y) {
        for (int x = 0; x < 2; ++x) {
            ivec2 halfPixel = clamp(first + ivec2(x, y), ivec2(0), last);
            ivec2 guide = guidePixel(halfPixel, extent);
            float guideDepth = fullDepth(guide);
            vec4 guideNormal = texelFetch(normalRoughness, guide, 0);
            if (guideDepth >= 1.0 || guideNormal.a < .5) continue;
            float depthGap = abs(viewPosition(guide, guideDepth, extent).z - center.z);
            float normalCosine = dot(viewNormal(guideNormal.rg), normal);
            if (depthGap >= depthTolerance || normalCosine < .75) continue;
            vec2 spatial = mix(1.0 - fraction, fraction, vec2(x, y));
            float weight = spatial.x * spatial.y * (1.0 - depthGap / depthTolerance) * pow(normalCosine, 8.0);
            weighted += weight * texelFetch(halfOcclusion, halfPixel, 0).r;
            total += weight;
        }
    }
    // 薄面在半分辨率输入中没有相容样本时保留无遮挡值。
    return total > 1e-5 ? weighted / total : 1.0;
}
#endif

void main() {
    ivec2 pixel = ivec2(gl_FragCoord.xy);
    ivec2 extent = textureSize(sceneDepth, 0);
#ifdef ENGINE_AO_BILATERAL
    visibility = bilateralVisibility(pixel, extent);
#else
    visibility = hemisphereVisibility(pixel, extent);
#endif
}
