// 直接光和分离求和的环境镜面共用材质正入射反射率 F0。
const float PI = 3.14159265359;

struct EnvironmentSpecular {
    vec3 probe;
    vec3 response;
};

float DistributionGGX(vec3 N, vec3 H, float roughnessValue) {
    float a = roughnessValue * roughnessValue;
    float a2 = a * a;
    float NdotH = max(dot(N, H), 0.0);
    float NdotH2 = NdotH * NdotH;
    float denom = (1.0 - NdotH2) + NdotH2 * a2;
    return a2 / max(PI * denom * denom, 1e-12);
}

float GeometrySchlickGGX(float NdotV, float roughnessValue) {
    float r = roughnessValue + 1.0;
    float k = (r * r) / 8.0;
    return NdotV / max(NdotV * (1.0 - k) + k, 0.001);
}

float GeometrySmith(vec3 N, vec3 V, vec3 L, float roughnessValue) {
    float NdotV = max(dot(N, V), 0.0);
    float NdotL = max(dot(N, L), 0.0);
    return GeometrySchlickGGX(NdotV, roughnessValue) * GeometrySchlickGGX(NdotL, roughnessValue);
}

vec3 FresnelSchlick(float cosTheta, vec3 F0) {
    return F0 + (1.0 - F0) * pow(clamp(1.0 - cosTheta, 0.0, 1.0), 5.0);
}
vec3 FresnelSchlickRoughness(float cosTheta, vec3 F0, float roughnessValue) {
    return F0 + (max(vec3(1.0 - roughnessValue), F0) - F0) * pow(clamp(1.0 - cosTheta, 0.0, 1.0), 5.0);
}

// 无清漆法线贴图时使用插值法线，让底漆颗粒只扰动底层高光。
vec3 coatNormal() {
    vec3 n = normalize(fs_in.Normal);
    return doubleSided && !gl_FrontFacing ? -n : n;
}

float coatWeight(vec3 V) {
    // 折射率 1.5 对应正入射反射率 0.04。
    if (!(clearcoat > 0.0)) return 0.0;
    return (1.0 - snowLayer) * (1.0 - puddleLayer) * clamp(clearcoat, 0.0, 1.0) * FresnelSchlick(abs(dot(coatNormal(), V)), vec3(.04)).r;
}

float coatRoughness() {
    return clamp(clearcoatRoughness, .04, 1.0);
}

// 返回尚未乘菲涅耳的镜面响应，包含入射余弦。
float specularResponse(vec3 N, vec3 V, vec3 L, vec3 H, float r) {
    float nl = dot(N, L);
    float nv = dot(N, V);
    if (nl <= 0.0 || nv <= 0.0) return 0.0;
    return DistributionGGX(N, H, r) * GeometrySmith(N, V, L, r) * nl / max(4.0 * nv * nl, 1e-7);
}

Lighting evaluatePBRLight(Surface surface, vec3 L, vec3 radiance) {
    vec3 N = surface.normal;
    vec3 V = surface.viewDir;
    vec3 sumVL = V + L;
    if (dot(sumVL, sumVL) < 1e-12) return Lighting(vec3(0.0), vec3(0.0));
    vec3 H = normalize(sumVL);
    // 平滑或扰动后的法线可能背向视线。漫反射只看入射余弦，镜面项单独检查观察方向。
    float cosine = max(dot(N, L), 0.0);
    vec3 F = FresnelSchlick(max(dot(H, V), 0.0), surface.f0);
    vec3 diffuse = (1.0 - F) * (1.0 - surface.metalness) * surface.albedo * (cosine / PI);
    vec3 specular = F * specularResponse(N, V, L, H, surface.roughness);
    if (clearcoat > 0.0) {
        float coat = specularResponse(coatNormal(), V, L, H, coatRoughness());
        specular = mix(specular, vec3(coat), coatWeight(V));
    }
    return Lighting(diffuse * radiance, specular * radiance);
}

EnvironmentSpecular sampleProbe(vec3 f0, float r, vec3 N, vec3 V) {
    const float MAX_REFLECTION_LOD = 4.0;
    vec3 prefiltered = textureLod(prefilterMap, reflect(-V, N), r * MAX_REFLECTION_LOD).rgb;
    vec2 brdf = texture(brdfLUT, vec2(clamp(dot(N, V), 0.0, 1.0), r)).rg;
    // ibl_brdf 已分别积分 Schlick 的 (1-Fc) 和 Fc，再引入视角项会重复抬亮掠射反射。
    vec3 response = f0 * brdf.x + brdf.y;
    return EnvironmentSpecular(prefiltered * response, response);
}

EnvironmentSpecular evaluateEnvironmentSpecular(vec3 f0, float roughnessValue, vec3 N, vec3 V) {
    vec3 tint = hasReflectionMap ? texture(reflectionMap, materialUV(fs_in.TexCoords, fs_in.TexCoords1, reflectionScaleSet, reflectionOffsetRotation), materialMipBias).rgb : vec3(1.0);
    float NdotV = clamp(dot(N, V), 0.0, 1.0);
    // 仅在没有积分表时，给 SSR 命中使用单次菲涅耳近似。
    if (!hasIBL) return EnvironmentSpecular(vec3(0.0), tint * FresnelSchlickRoughness(NdotV, f0, roughnessValue));
    EnvironmentSpecular result = sampleProbe(f0, roughnessValue, N, V);
    return EnvironmentSpecular(result.probe * tint, result.response * tint);
}

Lighting evaluateIBL(Surface surface) {
    vec3 N = surface.normal;
    vec3 V = surface.viewDir;
    vec3 f0 = surface.f0;
    float roughnessValue = surface.roughness;
    vec3 fresnel = FresnelSchlickRoughness(max(dot(N, V), 0.0), f0, roughnessValue);
    vec3 diffuseWeight = (vec3(1.0) - fresnel) * (1.0 - surface.metalness);
    vec3 diffuse = texture(irradianceMap, N).rgb * surface.albedo;
    EnvironmentSpecular specular = evaluateEnvironmentSpecular(f0, roughnessValue, N, V);
    if (clearcoat > 0.0) {
        // F0 取 1 得到积分的 A+B，仅保留几何可见性。菲涅耳由层间权重统一计算。
        vec3 coat = sampleProbe(vec3(1.0), coatRoughness(), coatNormal(), V).probe;
        specular.probe = mix(specular.probe, coat, coatWeight(V));
    }
    return Lighting(diffuseWeight * diffuse, specular.probe);
}
