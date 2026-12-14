#ifdef ENGINE_TRANSPARENT_FROXEL_FOG
#include "froxel_fog_depth.glsl"
uniform sampler3D fragmentIntegratedFog;
uniform sampler3D fragmentFogMedium;
#else
#include "analytic_fog.glsl"
#endif

layout(std140, column_major, binding = 3) uniform TransparentFog {
    float fragmentFogMaxDistance;
    vec2 fragmentFogExtent;
    mat4 fragmentFogInverseProjection;
#ifdef ENGINE_TRANSPARENT_FROXEL_FOG
    int fragmentFogTileSize;
    float fragmentFogNearDistance;
    int fragmentFogInterpolateIntegrated;
#else
    vec3 fragmentFogColor;
    float fragmentFogLogEyeExtinction;
    float fragmentFogHeightFalloff;
#endif
};

#ifdef ENGINE_TRANSPARENT_FROXEL_FOG
vec4 fragmentFogAtViewDepth(ivec2 pixel, float viewDepth) {
    return sampleIntegratedFog(fragmentIntegratedFog, fragmentFogMedium, pixel, viewDepth, fragmentFogInverseProjection,
        uvec2(fragmentFogExtent), uint(fragmentFogTileSize), fragmentFogNearDistance, fragmentFogMaxDistance, fragmentFogInterpolateIntegrated != 0);
}
#endif

vec4 fogAtTransparentFragment(ivec2 pixel, vec3 worldPosition) {
#ifdef ENGINE_TRANSPARENT_FROXEL_FOG
    return fragmentFogAtViewDepth(pixel, max(0.0, -(view * vec4(worldPosition, 1.0)).z));
#else
    vec3 fromEye = worldPosition - viewPos;
    float distance = length(fromEye);
    float directionY = distance > 0.0 ? clamp(fromEye.y / distance, -1.0, 1.0) : 0.0;
    float opacity = analyticFogOpacity(min(distance, fragmentFogMaxDistance), directionY,
        fragmentFogLogEyeExtinction, fragmentFogHeightFalloff);
    return vec4(fragmentFogColor * opacity, 1.0 - opacity);
#endif
}

#ifdef ENGINE_TRANSPARENT_GLASS_FOG
#ifdef ENGINE_TRANSPARENT_FROXEL_FOG
vec4 integrateFogColumnInterval(ivec2 column, float frontDepth, float backDepth) {
    vec3 ray = fogRayPerViewDepth(fragmentFogInverseProjection, uvec2(column),
        uvec2(fragmentFogExtent), uint(fragmentFogTileSize));
    float lengthPerDepth = length(ray);
    float rayLimit = fragmentFogMaxDistance / lengthPerDepth;
    backDepth = min(backDepth, rayLimit);
    // RGB 累积本区间的散射，A 累积光学厚度，保留背景所需的完整透射。
    vec4 interval = vec4(0.0);
    if (frontDepth >= backDepth) return interval;

    int layers = textureSize(fragmentFogMedium, 0).z;
    float fraction = log(max(frontDepth, fragmentFogNearDistance) / fragmentFogNearDistance) /
        log(fragmentFogMaxDistance / fragmentFogNearDistance);
    int first = clamp(int(fraction * float(layers)), 0, layers - 1);
    for (int layer = first; layer < layers; ++layer) {
        float start = max(frontDepth, fogSegmentStart(layer, layers, fragmentFogNearDistance, fragmentFogMaxDistance));
        float end = min(backDepth, fogSliceFar(layer + 1, layers, fragmentFogNearDistance, fragmentFogMaxDistance));
        if (end > start) {
            vec4 sampleMedium = texelFetch(fragmentFogMedium, ivec3(column, layer), 0);
            float opticalDepth = sampleMedium.a * (end - start) * lengthPerDepth;
            interval.rgb += exp(-interval.a) * sampleMedium.rgb * fogOpacityFromOpticalDepth(opticalDepth);
            interval.a += opticalDepth;
        }
        if (end >= backDepth) break;
    }
    return interval;
}

vec4 mixFogIntervals(vec4 a, vec4 b, float weight) {
    if (weight <= 0.0) return a;
    if (weight >= 1.0) return b;
    // 在线性域混合透射，再还原玻璃着色所需的光学厚度。
    // 提取共同的衰减，避免两条浓雾射线的透射同时下溢。
    float commonDepth = min(a.a, b.a);
    float transmission = mix(exp(commonDepth - a.a), exp(commonDepth - b.a), weight);
    return vec4(mix(a.rgb, b.rgb, weight), commonDepth - log(transmission));
}

vec4 integrateCurrentFogInterval(ivec2 pixel, float frontDepth, float backDepth) {
    FogFootprint f = fogFootprint(pixel, uvec2(fragmentFogExtent), uint(fragmentFogTileSize));
    vec4 rows[2];
    for (int i = 0; i < 2; ++i) {
        int y = i == 0 ? f.lower.y : f.upper.y;
        vec4 left = integrateFogColumnInterval(ivec2(f.lower.x, y), frontDepth, backDepth);
        rows[i] = left;
        if (f.weight.x > 0.0) {
            vec4 right = integrateFogColumnInterval(ivec2(f.upper.x, y), frontDepth, backDepth);
            rows[i] = mixFogIntervals(left, right, f.weight.x);
        }
        if (f.weight.y == 0.0) return rows[0];
    }
    return mixFogIntervals(rows[0], rows[1], f.weight.y);
}
#endif

vec4 fogBehindRefraction(ivec2 pixel, float frontDepth, float backDepth) {
    if (backDepth == 0.0) backDepth = fragmentFogMaxDistance;
    if (frontDepth >= backDepth) return vec4(0.0);
#ifdef ENGINE_TRANSPARENT_FROXEL_FOG
    // 从出口开始积分现态介质。半精度累计散射的舍入可抵消整个后段的增量。
    return integrateCurrentFogInterval(pixel, frontDepth, backDepth);
#else
    vec3 ray = fogRayFromRaster(fragmentFogInverseProjection, vec2(pixel) + .5, uvec2(fragmentFogExtent));
    float lengthPerDepth = length(ray);
    float directionY = clamp(dot(mat3(view)[1], ray / lengthPerDepth), -1.0, 1.0);
    float start = min(frontDepth * lengthPerDepth, fragmentFogMaxDistance);
    float end = min(backDepth * lengthPerDepth, fragmentFogMaxDistance);
    float logExitExtinction = fragmentFogLogEyeExtinction - fragmentFogHeightFalloff * directionY * start;
    float opticalDepth = analyticFogOpticalDepth(end - start, directionY, logExitExtinction, fragmentFogHeightFalloff);
    return vec4(fragmentFogColor * fogOpacityFromOpticalDepth(opticalDepth), opticalDepth);
#endif
}
#endif
