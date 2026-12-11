#version 420 core

layout(location = 0) out float visibility;
#include "screen_space_ao_surface.glsl"

const float pi = 3.14159265359;
const int sliceCount = 4;
const int samplesPerSide = 4;

float visibleHorizon(ivec2 pixel, ivec2 extent, vec3 center, vec3 normal, vec3 towardCamera, vec3 sliceSide,
    vec2 stepPixels, float hemisphereLimit) {
    float horizon = hemisphereLimit;
    ivec2 previous = pixel;
    for (int step = 1; step <= samplesPerSide; ++step) {
        ivec2 tap = pixel + ivec2(round(stepPixels * float(step)));
        if (any(lessThan(tap, ivec2(0))) || any(greaterThanEqual(tap, extent)) || all(equal(tap, previous))) continue;
        previous = tap;
        float depth = fullDepth(tap);
        if (depth >= 1.0) continue;
        vec3 difference = viewPosition(tap, depth, extent) - center;
        float distance = length(difference);
        if (distance < .001 || distance >= radius) continue;
        // 纹素取整可能把共面样本移到切片外。先按真实几何平面排除共面样本，再投影到积分切片。
        if (dot(normal, difference) <= max(.001, .02 * distance)) continue;
        float alongSlice = dot(sliceSide, difference);
        if (alongSlice <= 0.0) continue;
        // 角度从朝向相机的轴计。更小的挡光角缩小可见区间，远处样本逐渐回到无遮挡边界。
        float angle = atan(alongSlice, dot(towardCamera, difference));
        float fade = 1.0 - smoothstep(0.0, radius, distance);
        horizon = min(horizon, mix(hemisphereLimit, angle + .035, fade));
    }
    return horizon;
}

float integrateSliceSide(float horizon, float normalAngle) {
    // 在 [0, horizon] 积分 cos(theta - normalAngle) * sin(theta)。上界已夹到法线所在半球。
    float sine = sin(horizon);
    return .5 * cos(normalAngle) * sine * sine + sin(normalAngle) * (.5 * horizon - .25 * sin(2.0 * horizon));
}

void main() {
    visibility = 1.0;
    ivec2 halfPixel = ivec2(gl_FragCoord.xy);
    ivec2 extent = textureSize(sceneDepth, 0);
    ivec2 pixel = guidePixel(halfPixel, extent);
    float depth = fullDepth(pixel);
    if (depth >= 1.0 || texelFetch(normalRoughness, pixel, 0).a < .5) return;
    vec3 center = viewPosition(pixel, depth, extent);
    vec3 normal = geometryNormal(pixel, center, extent);
    if (dot(normal, normal) < .5) return;

    vec3 towardCamera = normalize(-center);
    vec2 focalPixels = .5 * abs(vec2(projection[0][0], projection[1][1])) * vec2(extent);
    vec2 reach = focalPixels * radius / max(-center.z, .001);
    float phase = .25 * float((halfPixel.x + halfPixel.y * 2) & 3);
    float visibleIntegral = 0.0;
    float openIntegral = 0.0;
    for (int slice = 0; slice < sliceCount; ++slice) {
        float angle = pi * (float(slice) + phase) / float(sliceCount);
        vec2 direction = vec2(cos(angle), sin(angle));
        vec3 inImagePlane = vec3(direction, 0.0);
        vec3 tangent = normalize(inImagePlane - towardCamera * dot(inImagePlane, towardCamera));
        vec2 projectedNormal = vec2(max(dot(normal, towardCamera), 0.0), dot(normal, tangent));
        float weight = length(projectedNormal);
        if (weight < 1e-5) continue;
        float normalAngle = atan(projectedNormal.y, projectedNormal.x);
        vec2 limits = clamp(vec2(.5 * pi + normalAngle, .5 * pi - normalAngle), 0.0, pi);
        vec2 stepPixels = reach * direction / float(samplesPerSide);
        float first = visibleHorizon(pixel, extent, center, normal, towardCamera, tangent, stepPixels, limits.x);
        float second = visibleHorizon(pixel, extent, center, normal, towardCamera, -tangent, -stepPixels, limits.y);
        visibleIntegral += weight * (integrateSliceSide(first, normalAngle) + integrateSliceSide(second, -normalAngle));
        openIntegral += weight * (integrateSliceSide(limits.x, normalAngle) + integrateSliceSide(limits.y, -normalAngle));
    }
    // 用同一离散切片的无遮挡积分归一化，避免有限方位数改变无障碍表面的亮度。
    if (openIntegral > 1e-5) visibility = clamp(1.0 - strength * (1.0 - visibleIntegral / openIntegral), 0.0, 1.0);
}
