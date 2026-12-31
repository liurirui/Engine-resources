#ifdef MATERIAL_VIEW_ENVIRONMENT
// x 为应用时间（秒），y 为视图云量 [0,1]。
uniform vec2 engineViewEnvironment;
#endif

#if defined(MATERIAL_LAKE) || defined(MATERIAL_OUTDOOR_SKY)
#include "../outdoor/sky.glsl"
#include "../outdoor/water.glsl"
#endif
#include "transmission.glsl"

struct ForwardRadiance {
    vec3 color;
    vec3 emissive;
    bool background;
};

ForwardRadiance shadeForwardSurface(vec3 albedo, vec3 N, vec2 mr, LightFootprint footprint) {
    vec3 V = normalize(viewPos - fs_in.FragPos);
#ifdef MATERIAL_OUTDOOR_SKY
    return ForwardRadiance(outdoorSky(-V), vec3(0.0), true);
#else
#ifdef MATERIAL_LAKE
    N = lakeNormal(fs_in.FragPos);
#endif
    // 材质在整次着色期间不变，F0 与贴图采样不随灯数重复。
    Surface surface = Surface(albedo, N, V, mr.x, mr.y, getF0(albedo, mr.x));
    Lighting direct = directLighting(surface, footprint);
    Lighting indirect = indirectLighting(surface, footprint);
    float indirectScale = getAmbientOcclusion() * (hasIBL ? iblIntensity : 1.0);
    vec3 emissive = getEmissiveColor() * (1.0 - snowLayer);
    vec3 diffuseLighting = direct.diffuse + indirect.diffuse * indirectScale;
#ifdef MATERIAL_TERRAIN_DETAIL
    // 只调制漫反射。镜面 F0 和反射替换阶段仍使用同一份原始底色。
    if (engineSceneStyle.x > 0.0)
        diffuseLighting *= mix(vec3(1.0), terrainTint(albedo, fs_in.FragPos, N, footprint.position), engineSceneStyle.x * (1.0 - snowLayer));
#endif
    vec3 specularLighting = direct.specular + indirect.specular * indirectScale;
    if (hasEngineTransmissionInput && transmission > 0.0) diffuseLighting = applyTransmission(diffuseLighting, N, V, surface.metalness);
#ifndef ENGINE_TOON_FORWARD
    // 两层镜面已混合。漫反射、透射和自发光统一穿过一次清漆。
    float baseWeight = 1.0 - coatWeight(V);
    diffuseLighting *= baseWeight;
    emissive *= baseWeight;
#endif
    vec3 rgb = diffuseLighting + specularLighting + emissive;
#if defined(MATERIAL_LAKE) && !defined(MATERIAL_OUTDOOR_IBL)
    rgb = lakeSurface(rgb, albedo, V, N);
#endif
    return ForwardRadiance(rgb, emissive, false);
#endif
}
