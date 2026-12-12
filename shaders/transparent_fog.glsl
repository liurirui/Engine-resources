#ifdef ENGINE_TRANSPARENT_FROXEL_FOG
#include "froxel_fog_depth.glsl"
uniform sampler3D fragmentIntegratedFog;
uniform sampler3D fragmentFogMedium;
#else
#include "analytic_fog.glsl"
#endif

layout(std140, column_major, binding = 3) uniform TransparentFog {
    float fragmentFogMaxDistance;
#ifdef ENGINE_TRANSPARENT_FROXEL_FOG
    vec2 fragmentFogExtent;
    int fragmentFogTileSize;
    float fragmentFogNearDistance;
    mat4 fragmentFogInverseProjection;
    int fragmentFogInterpolateIntegrated;
#else
    vec3 fragmentFogColor;
    float fragmentFogLogEyeExtinction;
    float fragmentFogHeightFalloff;
#endif
};

vec4 fogAtTransparentFragment(ivec2 pixel, vec3 worldPosition) {
#ifdef ENGINE_TRANSPARENT_FROXEL_FOG
    float viewDepth = max(0.0, -(view * vec4(worldPosition, 1.0)).z);
    return sampleIntegratedFog(fragmentIntegratedFog, fragmentFogMedium, pixel, viewDepth, fragmentFogInverseProjection,
        uvec2(fragmentFogExtent), uint(fragmentFogTileSize), fragmentFogNearDistance, fragmentFogMaxDistance, fragmentFogInterpolateIntegrated != 0);
#else
    vec3 fromEye = worldPosition - viewPos;
    float distance = length(fromEye);
    float directionY = distance > 0.0 ? clamp(fromEye.y / distance, -1.0, 1.0) : 0.0;
    float opacity = analyticFogOpacity(min(distance, fragmentFogMaxDistance), directionY,
        fragmentFogLogEyeExtinction, fragmentFogHeightFalloff);
    return vec4(fragmentFogColor * opacity, 1.0 - opacity);
#endif
}
