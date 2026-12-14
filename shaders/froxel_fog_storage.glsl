// 对应 CPU 的 FogGridParameters 与 FroxelMediumData。矩阵均按列存放。
#ifndef ENGINE_FOG_SEED
layout(std430, column_major, binding = 0) readonly buffer FogGrid {
    mat4 inverseProjection;
    mat4 worldFromView;
    vec4 extinction;
    vec4 fogColor;
    uvec4 raster;
    vec4 sampleOffset;
} grid;
#endif

#ifdef ENGINE_FOG_REPROJECT
layout(std430, column_major, binding = 4) readonly buffer FogTemporal {
    mat4 previousClipFromWorld;
    mat4 previousInverseProjection;
    vec4 previousEyeAndFeedback;
} temporal;
#endif

#ifdef ENGINE_FOG_INJECT
struct LocalMedium {
    mat4 localFromWorld;
    vec4 albedoExtinction;
    vec4 shapeNoise;
    vec4 phaseAmbient;
};

layout(std430, column_major, binding = 3) readonly buffer LocalMedia {
    LocalMedium media[];
};
layout(std430, binding = 4) readonly buffer LocalTileTable {
    uint tileTable[];
};
#endif

#ifdef ENGINE_FOG_DIRECTIONAL
layout(std430, column_major, binding = 5) readonly buffer FogDirectional {
    mat4 clipFromWorld[4];
    vec4 cascadeEnds;
    vec4 cascadeBlendStarts;
    vec4 constantDepthBias;
    vec4 propagationAndAnisotropy;
    vec4 colorIntensity;
    vec4 globalAlbedo;
    uvec4 shadow;
} sun;
#endif

#ifdef ENGINE_FOG_CLUSTERED
layout(std430, column_major, binding = 11) readonly buffer FogLocalLights {
    vec4 albedoAndAnisotropy;
    uvec4 budgets; // 局部灯预算、阴影灯预算、图集列数、有效瓦片数。
#ifdef ENGINE_FOG_LOCAL_SHADOWS
    mat4 shadowClipFromWorld[16];
    vec4 shadowDepthScale[4];
#endif
} localFogLight;
#endif
