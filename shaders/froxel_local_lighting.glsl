#include "lighting/cluster_data.glsl"
#include "lighting/cluster_query.glsl"
#include "lighting/local_light_radiance.glsl"

vec3 localFroxelRadiance(vec3 albedo, vec3 worldPosition, vec3 viewRay, vec2 rasterCenter, float viewDepth) {
    vec3 outgoing = -normalize(mat3(grid.worldFromView) * viewRay);
    // 前向灯表从相机近面起步。首段的近面内样本直接检查上传灯表，仍受每体素预算限制。
    bool beforeNear = viewDepth < cluster.depthRange.x;
    uvec2 span = beforeNear ? uvec2(0, cluster.viewportTileLightCount.w) : clusterLightSpan(rasterCenter, viewDepth);
    vec3 radiance = vec3(0.0);
    uint usedLights = 0u;
    for (uint i = 0u; i < span.y && usedLights < localFogLight.budgets.x; ++i) {
        uint index = beforeNear ? i : clusterIndices.values[span.x + i];
        LocalLightData light = clusterLights.values[index];
        vec3 fromLight = worldPosition - light.positionRange.xyz;
        float distance = length(fromLight);
        float range = light.kind == 0 ? max(light.positionRange.w, .01) : light.positionRange.w;
        if (!(distance > .001 && distance < range && light.colorIntensity.w > 0.0) ||
            !any(greaterThan(light.colorIntensity.rgb, vec3(0.0)))) continue;

        vec3 propagation = fromLight / distance;
        float cone = light.kind == 0 ? 1.0 : localConeAttenuation(dot(propagation, light.directionOuterCos.xyz),
            light.directionOuterCos.w, light.attenuationInnerCos.w);
        if (cone == 0.0) continue;
        float attenuation = cone * localDistanceAttenuation(distance, range, light.attenuationInnerCos.xyz);
        float phase = fogPhase(dot(propagation, outgoing), localFogLight.albedoAndAnisotropy.w);
        vec3 contribution = weightedFogLight(light.colorIntensity, albedo * (attenuation * phase));
        if (!any(greaterThan(contribution, vec3(0.0)))) continue;
        radiance += contribution;
        ++usedLights;
    }
    return radiance;
}
