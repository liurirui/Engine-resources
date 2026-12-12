#include "analytic_fog.glsl"

// 视锥深度层按正向视距对数分布，第一个积分段覆盖从相机到第一层远边界。
float fogSliceFar(int boundary, int sliceCount, float nearDistance, float farDistance) {
    return nearDistance * pow(farDistance / nearDistance, float(boundary) / float(sliceCount));
}

float fogSegmentStart(int slice, int sliceCount, float nearDistance, float farDistance) {
    return slice == 0 ? 0.0 : fogSliceFar(slice, sliceCount, nearDistance, farDistance);
}

vec2 fogTileCenter(uvec2 tile, uvec2 sceneExtent, uint tileSize) {
    uvec2 first = tile * tileSize;
    uvec2 end = first + min(uvec2(tileSize), sceneExtent - first);
    return .5 * (vec2(first) + vec2(end));
}

vec3 fogRayPerViewDepth(mat4 inverseProjection, uvec2 tile, uvec2 sceneExtent, uint tileSize) {
    vec2 ndc = 2.0 * fogTileCenter(tile, sceneExtent, tileSize) / vec2(sceneExtent) - 1.0;
    vec4 view = inverseProjection * vec4(ndc, 0.0, 1.0);
    return view.xyz / -view.z;
}
