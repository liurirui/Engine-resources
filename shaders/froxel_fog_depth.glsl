#include "analytic_fog.glsl"

// 视锥深度层按正向视距对数分布，第一个积分段覆盖从相机到第一层远边界。
float fogSliceFar(int boundary, int sliceCount, float nearDistance, float farDistance) {
    return nearDistance * pow(farDistance / nearDistance, float(boundary) / float(sliceCount));
}

float fogSegmentStart(int slice, int sliceCount, float nearDistance, float farDistance) {
    return slice == 0 ? 0.0 : fogSliceFar(slice, sliceCount, nearDistance, farDistance);
}

vec2 fogTileSample(uvec2 tile, uvec2 sceneExtent, uint tileSize, vec2 offset) {
    uvec2 first = tile * tileSize;
    uvec2 end = first + min(uvec2(tileSize), sceneExtent - first);
    return .5 * (vec2(first) + vec2(end)) + offset * vec2(end - first);
}

vec2 fogTileCenter(uvec2 tile, uvec2 sceneExtent, uint tileSize) {
    return fogTileSample(tile, sceneExtent, tileSize, vec2(0.0));
}

vec3 fogRayFromRaster(mat4 inverseProjection, vec2 raster, uvec2 sceneExtent) {
    vec2 ndc = 2.0 * raster / vec2(sceneExtent) - 1.0;
    vec4 view = inverseProjection * vec4(ndc, 0.0, 1.0);
    return view.xyz / -view.z;
}

vec3 fogRayPerViewDepth(mat4 inverseProjection, uvec2 tile, uvec2 sceneExtent, uint tileSize) {
    return fogRayFromRaster(inverseProjection, fogTileCenter(tile, sceneExtent, tileSize), sceneExtent);
}

#if defined(ENGINE_FROXEL_FOG) || defined(ENGINE_TRANSPARENT_FROXEL_FOG)
// 从同一雾列的积分边界恢复视深处的累计散射和透射。
vec4 sampleIntegratedFog(sampler3D integratedFog, sampler3D fogMedium, ivec2 pixel, float viewDepth,
    mat4 inverseProjection, uvec2 sceneExtent, uint tileSize, float nearDistance, float maxDistance, bool interpolateIntegratedFog) {
    int levels = textureSize(integratedFog, 0).z;
    ivec2 xy = pixel / int(tileSize);
    vec3 columnRay = fogRayPerViewDepth(inverseProjection, uvec2(xy), sceneExtent, tileSize);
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
#endif
