#ifdef ENGINE_FOG_DIRECTIONAL_SHADOWS
#include "lighting/directional_shadow_compare.glsl"
layout(binding = 6) uniform sampler2D fogDirectionalDepth;

float fogDirectionalShadowAt(int index, vec3 position, int projections) {
    vec4 clip = sun.clipFromWorld[index] * vec4(position, 1.0);
    float tileScale = projections > 1 ? .5 : 1.0;
    vec2 tileOrigin = vec2(index % 2, index / 2) * .5;
    // 介质无接收平面。用对应投影的常量偏置，与表面共用其余比较规则。
    return directionalShadowPcf(fogDirectionalDepth, clip, tileOrigin, tileScale, sun.constantDepthBias[index],
        int(sun.shadow.y), vec2(0.0));
}

float fogDirectionalVisibility(vec3 position, float viewDepth) {
    int count = int(sun.shadow.x);
    if (count == 1) return 1.0 - fogDirectionalShadowAt(0, position, count);
    for (int index = 0; index < count; ++index) {
        if (viewDepth > sun.cascadeEnds[index]) continue;
        float blocked = fogDirectionalShadowAt(index, position, count);
        float blendStart = sun.cascadeBlendStarts[index];
        float end = sun.cascadeEnds[index];
        if (index + 1 < count && end > blendStart && viewDepth > blendStart) {
            float blend = smoothstep(blendStart, end, viewDepth);
            blocked = mix(blocked, fogDirectionalShadowAt(index + 1, position, count), blend);
        }
        return 1.0 - blocked;
    }
    return 1.0;
}
#endif

vec3 directionalFroxelRadiance(vec3 albedo, vec3 centerFromEye, vec3 viewRay, float viewDepth) {
    vec3 outgoing = -normalize(mat3(grid.worldFromView) * viewRay);
    float phase = fogPhase(dot(sun.propagationAndAnisotropy.xyz, outgoing), sun.propagationAndAnisotropy.w);
    float visibility = 1.0;
#ifdef ENGINE_FOG_DIRECTIONAL_SHADOWS
    visibility = fogDirectionalVisibility(grid.worldFromView[3].xyz + centerFromEye, viewDepth);
#endif
    return weightedFogLight(sun.colorIntensity, albedo * (visibility * phase));
}
