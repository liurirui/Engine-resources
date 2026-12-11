#version 420 core
#ifdef ENGINE_CLUSTERED_LIGHTS
#extension GL_ARB_shader_storage_buffer_object : require
#include "lighting/cluster_data.glsl"
#endif
#include "default_lit_blocks.glsl"
#ifdef ENGINE_RIGID_VELOCITY
layout (location = 0) out vec2 SurfaceVelocity;
layout (location = 1) out vec4 VelocityValidity;
#elif defined(ENGINE_NORMAL_ROUGHNESS)
layout (location = 0) out vec4 SurfaceNormalRoughness;
#elif defined(ENGINE_REFLECTION_TERMS)
layout (location = 0) out vec4 SurfaceProbeSpecular;
layout (location = 1) out vec4 SurfaceReflectionResponse;
#else
layout (location = 0) out vec4 SceneColor;
layout (location = 1) out vec4 BloomColor;
#endif

in VS_OUT {
    vec3 FragPos;
    vec3 Normal;
    vec2 TexCoords;
    vec4 FragPosLightSpace;
    mat3 TBN;
#ifdef ENGINE_RIGID_VELOCITY
    vec4 currentStableClip;
    vec4 previousStableClip;
#endif
} fs_in;

struct Direction_Light {
    vec3 direction;
    vec3 color;
    float intensity;
};
uniform Direction_Light light;

#ifndef ENGINE_CLUSTERED_LIGHTS
struct Point_Light {
    vec3 position;
    vec3 color;
    float intensity;
    float constant;
    float linear;
    float quadratic;
    float range;
    int firstShadowTile;
};
uniform Point_Light point[8];
uniform int pointLightCount;

struct Spot_Light {
    vec3 position;
    vec3 direction;
    vec3 color;
    vec3 attenuation;
    float intensity;
    float range;
    float innerCos;
    float outerCos;
    int shadowTile;
};
uniform Spot_Light spot[8];
uniform int spotLightCount;
#endif

uniform sampler2D diffuseMap;
uniform sampler2D normalMap;
uniform sampler2D specularMap;
uniform sampler2D reflectionMap;
uniform sampler2D metallicMap;
uniform sampler2D roughnessMap;
uniform sampler2D metallicRoughnessMap;
uniform sampler2D aoMap;
uniform sampler2D emissiveMap;
uniform sampler2D shadowMap;
uniform sampler2D directionalCascadeAtlas;
uniform sampler2D localShadowAtlas;
uniform samplerCube irradianceMap;
uniform samplerCube prefilterMap;
uniform sampler2D brdfLUT;
#if !defined(ENGINE_RIGID_VELOCITY) && !defined(ENGINE_NORMAL_ROUGHNESS) && !defined(ENGINE_REFLECTION_TERMS)
uniform sampler2D engineScreenSpaceInput;
uniform bool hasEngineScreenSpaceAo;
uniform bool hasEngineTransmissionInput;
#endif

uniform bool hasIBL;
uniform float iblIntensity;

layout(std140, binding = 1) uniform Material {
    vec3 ambientColor;
    vec3 diffuseColor;
    vec3 specularColor;
    vec3 emissiveColor;
    float metallic;
    float roughness;
    float opacity;
    int alphaMode;
    float alphaCutoff;
    float materialMipBias;
    float normalScale;
    float occlusionStrength;
    bool doubleSided;
    bool usesSpecularGlossinessWorkflow;
    bool hasDiffuseMap;
    bool hasNormalMap;
    bool hasSpecularMap;
    bool hasReflectionMap;
    bool hasMetallicMap;
    bool hasRoughnessMap;
    bool hasMetallicRoughnessMap;
    bool hasAoMap;
    bool hasEmissiveMap;
    float transmission;
    float transmissionIor;
    float transmissionThickness;
    vec3 transmissionAbsorption;
};

const float PI = 3.14159265359;

vec3 getBaseColor();
vec3 getNormal();
float getMetallic();
float getRoughness();
float getAmbientOcclusion();
vec3 getEmissiveColor();

vec3 getF0(vec3 albedo, float metalness);
float DirectionShadow(vec4 fragPosLightSpace, vec3 normal);
vec3 directionalCascadeColor();
float localShadow(int tile, vec3 lightPosition);
int pointShadowFace(vec3 fromLight);
float localDistanceAttenuation(float distance, float range, vec3 coefficients);
struct PbrLighting {
    vec3 diffuse;
    vec3 specular;
};
PbrLighting evaluatePBRLight(vec3 albedo, float metalness, float roughnessValue, vec3 N, vec3 V, vec3 L, vec3 radiance);
float DistributionGGX(vec3 N, vec3 H, float roughnessValue);
float GeometrySchlickGGX(float NdotV, float roughnessValue);
float GeometrySmith(vec3 N, vec3 V, vec3 L, float roughnessValue);
vec3 FresnelSchlick(float cosTheta, vec3 F0);
vec3 FresnelSchlickRoughness(float cosTheta, vec3 F0, float roughnessValue);

#if !defined(ENGINE_RIGID_VELOCITY) && !defined(ENGINE_NORMAL_ROUGHNESS) && !defined(ENGINE_REFLECTION_TERMS)
bool validTransmissionSample(vec4 value, float exitDepth) {
    return value.a == 0.0 || value.a >= exitDepth;
}

vec3 sampleTransmissionBackground(vec4 exitClip, float exitDepth) {
    ivec2 extent = textureSize(engineScreenSpaceInput, 0);
    vec4 center = texelFetch(engineScreenSpaceInput, ivec2(gl_FragCoord.xy), 0);
    vec3 fallback = validTransmissionSample(center, exitDepth) ? center.rgb : vec3(0.0);
    if (!(exitClip.w > 0.0) || isinf(exitClip.w)) return fallback;
    vec2 uv = exitClip.xy / exitClip.w * .5 + .5;
    if (any(isnan(uv)) || any(lessThan(uv, vec2(0.0))) || any(greaterThanEqual(uv, vec2(1.0)))) return fallback;
    vec2 texel = uv * vec2(extent) - .5;
    ivec2 lower = ivec2(floor(texel));
    vec2 blend = fract(texel);
    vec3 total = vec3(0.0);
    float totalWeight = 0.0;
    for (int y = 0; y < 2; ++y) {
        for (int x = 0; x < 2; ++x) {
            ivec2 pixel = clamp(lower + ivec2(x, y), ivec2(0), extent - 1);
            vec4 sampleData = texelFetch(engineScreenSpaceInput, pixel, 0);
            // 折射偏移跨过轮廓时跳过出口前的不透明表面，剩余样本重新归一。
            if (!validTransmissionSample(sampleData, exitDepth)) continue;
            float weight = (x == 0 ? 1.0 - blend.x : blend.x) * (y == 0 ? 1.0 - blend.y : blend.y);
            total += sampleData.rgb * weight;
            totalWeight += weight;
        }
    }
    return totalWeight > 0.0 ? total / totalWeight : fallback;
}

vec3 applyTransmission(vec3 diffuseLighting, vec3 N, vec3 V, float metalness) {
    vec3 inside = refract(-V, N, 1.0 / transmissionIor);
    float cosineInside = -dot(inside, N);
    if (!(cosineInside > 0.0)) return diffuseLighting;
    // 以平行界面近似玻璃，世界单位法向厚度换算为介质中的行进距离。
    float path = min(transmissionThickness, 1000.0) / max(cosineInside, .05);
    vec4 surfaceView = view * vec4(fs_in.FragPos, 1.0);
    vec4 exitView = surfaceView + view * vec4(inside * path, 0.0);
    float exitDepth = max(-surfaceView.z, -exitView.z);
    float depthTolerance = max(.002, exitDepth * .001);
    vec3 background = sampleTransmissionBackground(projection * exitView, exitDepth - depthTolerance);
    vec3 transmitted = background * exp(-transmissionAbsorption * path);
    float iorRatio = (transmissionIor - 1.0) / (transmissionIor + 1.0);
    float fresnel = transmissionIor > 1.0 ? FresnelSchlick(max(dot(N, V), 0.0), vec3(iorRatio * iorRatio)).r : 0.0;
    // 反射份额已由原镜面 BRDF 加权。透射只替换漫反射，出射光另乘界面透射率。
    float transmittedFraction = transmission * (1.0 - metalness);
    return mix(diffuseLighting, transmitted * (1.0 - fresnel), transmittedFraction);
}
#endif

struct EnvironmentSpecular {
    vec3 probe;
    vec3 response;
};
PbrLighting evaluateIBL(vec3 albedo, float metalness, float roughnessValue, vec3 N, vec3 V);
EnvironmentSpecular evaluateEnvironmentSpecular(vec3 fresnel, float roughnessValue, vec3 N, vec3 V);

void addDirectLight(inout PbrLighting total, PbrLighting light) {
    total.diffuse += light.diffuse;
    total.specular += light.specular;
}

PbrLighting evaluateLocalLight(vec3 albedo, float metalness, float roughnessValue, vec3 N, vec3 V,
    vec4 positionRange, vec4 colorIntensity, vec4 attenuationInnerCos, vec4 directionOuterCos,
    int shadowTile, bool isSpot) {
    vec3 toLight = positionRange.xyz - fs_in.FragPos;
    float distance = length(toLight);
    float range = isSpot ? positionRange.w : max(positionRange.w, 0.01);
    if (!(distance > 0.001 && distance < range && colorIntensity.w > 0.0)) return PbrLighting(vec3(0.0), vec3(0.0));
    vec3 L = toLight / distance;
    float cone = 1.0;
    if (isSpot) {
        float coneCos = dot(-L, directionOuterCos.xyz);
        if (coneCos < directionOuterCos.w) return PbrLighting(vec3(0.0), vec3(0.0));
        if (attenuationInnerCos.w > directionOuterCos.w)
            cone = smoothstep(directionOuterCos.w, attenuationInnerCos.w, coneCos);
    } else if (shadowTile >= 0) {
        shadowTile += pointShadowFace(-toLight);
    }
    vec3 radiance = colorIntensity.rgb * colorIntensity.w * cone * localDistanceAttenuation(distance, range, attenuationInnerCos.xyz);
    float shadow = localShadow(shadowTile, positionRange.xyz);
    return evaluatePBRLight(albedo, metalness, roughnessValue, N, V, L, radiance * (1.0 - shadow));
}

#ifdef ENGINE_CLUSTERED_LIGHTS
uvec2 fragmentLightSpan() {
    // 两后端的场景附件都以左下角为引擎原点。深度取片元自身的正向视距，透明与不透明共用网格。
    uvec3 dimensions = cluster.dimensionsCapacity.xyz;
    uvec2 tile = min(uvec2(gl_FragCoord.xy) / cluster.viewportTileLightCount.z, dimensions.xy - 1u);
    float depth = max(-(cluster.viewFromWorld * vec4(fs_in.FragPos, 1.0)).z, cluster.depthRange.x);
    float logarithmicDepth = (log(depth) - cluster.depthRange.w) / cluster.depthRange.z;
    uint slice = min(uint(max(logarithmicDepth, 0.0) * float(dimensions.z)), dimensions.z - 1u);
    return clusterSpans.values[(slice * dimensions.y + tile.y) * dimensions.x + tile.x];
}
#endif

void main() {
    float alpha = opacity * (hasDiffuseMap ? texture(diffuseMap, fs_in.TexCoords, materialMipBias).a : 1.0);
    if (alphaMode == 1 && alpha < alphaCutoff) discard;
#ifdef ENGINE_RIGID_VELOCITY
    vec4 current = fs_in.currentStableClip;
    vec4 previous = fs_in.previousStableClip;
    SurfaceVelocity = vec2(0.0);
    VelocityValidity = vec4(0.0);
    if (hasPreviousPose && current.w > 0.0 && previous.w > 0.0 && !isinf(current.w) && !isinf(previous.w)) {
        vec2 delta = 0.5 * (current.xy / current.w - previous.xy / previous.w);
        // RG16F 可表示的最大有限值为 65504；任一分量无效时保留零位移和无效标志。
        if (all(lessThanEqual(abs(delta), vec2(65504.0)))) {
            SurfaceVelocity = delta;
            // 透视相机的 clip.w 等于正向视空间深度。复用有效位附件的三个空字节，保留指数和高 15 位尾数。
            uint bits = floatBitsToUint(previous.w);
            uvec3 bytes = (uvec3(bits >> 24u, bits >> 16u, bits >> 8u) & uvec3(255u));
            VelocityValidity = vec4(1.0, vec3(bytes) / 255.0);
        }
    }
#else
    vec3 N = getNormal();
    if (doubleSided && !gl_FrontFacing) N = -N;
    float roughnessValue = getRoughness();
#ifdef ENGINE_NORMAL_ROUGHNESS
    // 投影到八面体表面，将下半球折到方形的四角。零分量选正侧，使负 Z 极点可逆。
    float normalL1 = abs(N.x) + abs(N.y) + abs(N.z);
    if (!(normalL1 > 0.0) || isinf(normalL1) || isnan(roughnessValue)) {
        SurfaceNormalRoughness = vec4(0.0);
        return;
    }
    vec2 oct = N.xy / normalL1;
    if (N.z < 0.0) oct = (1.0 - abs(oct.yx)) * mix(vec2(-1.0), vec2(1.0), greaterThanEqual(oct, vec2(0.0)));
    SurfaceNormalRoughness = vec4(oct * 0.5 + 0.5, roughnessValue, 1.0);
#elif defined(ENGINE_REFLECTION_TERMS)
    vec3 V = normalize(viewPos - fs_in.FragPos);
    vec3 f0 = getF0(getBaseColor(), getMetallic());
    vec3 fresnel = FresnelSchlickRoughness(max(dot(N, V), 0.0), f0, roughnessValue);
    EnvironmentSpecular specular = evaluateEnvironmentSpecular(fresnel, roughnessValue, N, V);
    // 材质 AO 同时作用于已有探针照明和替换它的屏幕镜面光。
    float scale = getAmbientOcclusion() * (hasIBL ? iblIntensity : 1.0);
    SurfaceProbeSpecular = vec4(specular.probe * scale, 0.0);
    SurfaceReflectionResponse = vec4(specular.response * scale, 0.0);
#else
    if (alphaMode != 2) alpha = 1.0;
    if (visualizeDirectionalCascades) {
        SceneColor = vec4(directionalCascadeColor(), alpha);
        BloomColor = vec4(0.0, 0.0, 0.0, alpha);
        return;
    }
    vec3 albedo = getBaseColor();
    vec3 V = normalize(viewPos - fs_in.FragPos);
    float metalness = getMetallic();
    float ao = getAmbientOcclusion();

    PbrLighting indirect = hasIBL ? evaluateIBL(albedo, metalness, roughnessValue, N, V)
        : PbrLighting(ambientColor * albedo, vec3(0.0));
    if (hasEngineScreenSpaceAo) indirect.diffuse *= texelFetch(engineScreenSpaceInput, ivec2(gl_FragCoord.xy), 0).r;
    // 材质 AO 继续作用于两项环境光照。分出的漫反射与镜面项可独立参与屏幕空间合成。
    float indirectScale = ao * (hasIBL ? iblIntensity : 1.0);
    PbrLighting direct = PbrLighting(vec3(0.0), vec3(0.0));

    if (light.intensity > 0.0) {
        vec3 L = normalize(-light.direction);
        vec3 radiance = light.color * light.intensity;
        float shadow = receiveShadows ? DirectionShadow(fs_in.FragPosLightSpace, N) : 0.0;
        addDirectLight(direct, evaluatePBRLight(albedo, metalness, roughnessValue, N, V, L, radiance * (1.0 - shadow)));
    }

#ifdef ENGINE_CLUSTERED_LIGHTS
    uvec2 span = fragmentLightSpan();
    for (uint i = 0u; i < span.y; ++i) {
        LocalLightData entry = clusterLights.values[clusterIndices.values[span.x + i]];
        addDirectLight(direct, evaluateLocalLight(albedo, metalness, roughnessValue, N, V, entry.positionRange, entry.colorIntensity,
            entry.attenuationInnerCos, entry.directionOuterCos, entry.firstShadowTile, entry.kind != 0));
    }
#else
    int lightCount = clamp(pointLightCount, 0, point.length());
    for (int i = 0; i < lightCount; ++i) {
        Point_Light entry = point[i];
        addDirectLight(direct, evaluateLocalLight(albedo, metalness, roughnessValue, N, V, vec4(entry.position, entry.range),
            vec4(entry.color, entry.intensity), vec4(entry.constant, entry.linear, entry.quadratic, 0.0),
            vec4(0.0), entry.firstShadowTile, false));
    }
    int spots = clamp(spotLightCount, 0, spot.length());
    for (int i = 0; i < spots; ++i) {
        Spot_Light entry = spot[i];
        addDirectLight(direct, evaluateLocalLight(albedo, metalness, roughnessValue, N, V, vec4(entry.position, entry.range),
            vec4(entry.color, entry.intensity), vec4(entry.attenuation, entry.innerCos),
            vec4(entry.direction, entry.outerCos), entry.shadowTile, true));
    }
#endif

    vec3 emissive = getEmissiveColor();
    vec3 diffuseLighting = direct.diffuse + indirect.diffuse * indirectScale;
    vec3 specularLighting = direct.specular + indirect.specular * indirectScale;
    if (hasEngineTransmissionInput && transmission > 0.0) diffuseLighting = applyTransmission(diffuseLighting, N, V, metalness);
    vec3 rgb = diffuseLighting + specularLighting + emissive;
#ifdef ENGINE_WEIGHTED_TRANSPARENCY
    float coverage = clamp(alpha, 0.0, 1.0);
    // 适合粒子的小范围重叠。权重由覆盖率决定，颜色和泛光使用同一归一化分母。
    float contribution = coverage * max(.01, coverage * coverage);
    SceneColor = vec4(rgb * contribution, contribution);
    // 累加 −log(1−opacity) 后再取 exp(−累加值)，等同于各层透过率连乘。
    BloomColor = vec4(emissive * contribution, -log(max(1.0 - coverage, .000001)));
#else
    SceneColor = vec4(rgb, alpha);
    BloomColor = vec4(emissive, alpha);
#endif
#endif
#endif
}

vec3 getBaseColor() {
    vec3 baseColor = diffuseColor;
    if (hasDiffuseMap) {
        baseColor *= texture(diffuseMap, fs_in.TexCoords, materialMipBias).rgb;
    }
    return baseColor;
}

vec3 getNormal() {
#ifdef MATERIAL_NORMAL_MAP
    if (hasNormalMap) {
        vec3 tangentNormal = texture(normalMap, fs_in.TexCoords, materialMipBias).rgb * 2.0 - 1.0;
        tangentNormal.xy *= normalScale;
        vec3 N = normalize(fs_in.Normal);
        vec3 T = normalize(fs_in.TBN[0] - N * dot(N, fs_in.TBN[0]));
        float signB = dot(cross(N, T), fs_in.TBN[1]) < 0.0 ? -1.0 : 1.0;
        return normalize(mat3(T, cross(N, T) * signB, N) * tangentNormal);
    }
#endif
    return normalize(fs_in.Normal);
}

float getMetallic() {
    float value = metallic;
    if (hasMetallicRoughnessMap) {
        value *= texture(metallicRoughnessMap, fs_in.TexCoords, materialMipBias).b;
    }
    else if (hasMetallicMap) {
        value *= texture(metallicMap, fs_in.TexCoords, materialMipBias).r;
    }
    return clamp(value, 0.0, 1.0);
}

float getRoughness() {
    float value = roughness;
    if (hasMetallicRoughnessMap) {
        value *= texture(metallicRoughnessMap, fs_in.TexCoords, materialMipBias).g;
    }
    else if (hasRoughnessMap) {
        value *= texture(roughnessMap, fs_in.TexCoords, materialMipBias).r;
    }
    return clamp(value, 0.04, 1.0);
}

float getAmbientOcclusion() {
    if (hasAoMap) {
        return mix(1.0, texture(aoMap, fs_in.TexCoords, materialMipBias).r, occlusionStrength);
    }
    return 1.0;
}

vec3 getEmissiveColor() {
    if (hasEmissiveMap) {
        return texture(emissiveMap, fs_in.TexCoords, materialMipBias).rgb * emissiveColor;
    }
    return emissiveColor;
}

vec3 getF0(vec3 albedo, float metalness) {

    vec3 dielectricF0 = vec3(0.04);

    if (usesSpecularGlossinessWorkflow) {
        dielectricF0 = specularColor;
        if (hasSpecularMap) {
            dielectricF0 *= texture(specularMap, fs_in.TexCoords, materialMipBias).rgb;
        }
        dielectricF0 = clamp(dielectricF0, vec3(0.0), vec3(1.0));
    }

    return mix(dielectricF0, albedo, metalness);

}



PbrLighting evaluatePBRLight(vec3 albedo, float metalness, float roughnessValue, vec3 N, vec3 V, vec3 L, vec3 radiance) {
    vec3 sumVL = V + L;
    if (dot(sumVL, sumVL) < 1e-12) return PbrLighting(vec3(0.0), vec3(0.0));
    vec3 H = normalize(sumVL);
    float NdotL = max(dot(N, L), 0.0);
    float NdotV = max(dot(N, V), 0.0);
    if (NdotL <= 0.0 || NdotV <= 0.0) {
        return PbrLighting(vec3(0.0), vec3(0.0));
    }

    vec3 F0 = getF0(albedo, metalness);
    vec3 F = FresnelSchlick(max(dot(H, V), 0.0), F0);
    float NDF = DistributionGGX(N, H, roughnessValue);
    float G = GeometrySmith(N, V, L, roughnessValue);

    vec3 numerator = NDF * G * F;
    float denominator = max(4.0 * NdotV * NdotL, 1e-7);
    vec3 specularBRDF = numerator / denominator;

    vec3 kS = F;
    vec3 kD = (vec3(1.0) - kS) * (1.0 - metalness);
    vec3 diffuseBRDF = kD * albedo / PI;

    vec3 incidentLight = radiance * NdotL;
    return PbrLighting(diffuseBRDF * incidentLight, specularBRDF * incidentLight);
}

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

EnvironmentSpecular evaluateEnvironmentSpecular(vec3 fresnel, float roughnessValue, vec3 N, vec3 V) {
    vec3 tint = hasReflectionMap ? texture(reflectionMap, fs_in.TexCoords, materialMipBias).rgb : vec3(1.0);
    // 缺少探针与 BRDF 查找表时，使用同一 Fresnel 项估计已命中的镜面响应。
    if (!hasIBL) return EnvironmentSpecular(vec3(0.0), tint * fresnel);
    vec3 R = reflect(-V, N);
    const float MAX_REFLECTION_LOD = 4.0;
    vec3 prefilteredColor = textureLod(prefilterMap, R, roughnessValue * MAX_REFLECTION_LOD).rgb * tint;
    vec2 brdf = texture(brdfLUT, vec2(max(dot(N, V), 0.0), roughnessValue)).rg;
    vec3 scale = fresnel * brdf.x + brdf.y;
    return EnvironmentSpecular(prefilteredColor * scale, tint * scale);
}

PbrLighting evaluateIBL(vec3 albedo, float metalness, float roughnessValue, vec3 N, vec3 V) {
    vec3 fresnel = FresnelSchlickRoughness(max(dot(N, V), 0.0), getF0(albedo, metalness), roughnessValue);
    vec3 diffuseWeight = (vec3(1.0) - fresnel) * (1.0 - metalness);
    vec3 diffuse = texture(irradianceMap, N).rgb * albedo;
    EnvironmentSpecular specular = evaluateEnvironmentSpecular(fresnel, roughnessValue, N, V);
    return PbrLighting(diffuseWeight * diffuse, specular.probe);
}
vec2 directionalReceiverDepthGradient(mat4 clipFromWorld) {
    vec3 x = vec3(clipFromWorld[0].x, clipFromWorld[1].x, clipFromWorld[2].x);
    vec3 y = vec3(clipFromWorld[0].y, clipFromWorld[1].y, clipFromWorld[2].y);
    vec3 z = vec3(clipFromWorld[0].z, clipFromWorld[1].z, clipFromWorld[2].z);
    vec3 scale = vec3(length(x), length(y), length(z));
    if (any(lessThanEqual(scale, vec3(0.0)))) return vec2(0.0);
    vec3 surface = normalize(fs_in.Normal);
    float zNormal = dot(surface, z / scale.z);
    if (abs(zNormal) < .15) return vec2(0.0);
    // 以接收面的插值顶点法线近似局部平面，换算各 XY 取样位移对应的深度增量。
    vec2 slope = -vec2(dot(surface, x / scale.x), dot(surface, y / scale.y)) / zNormal;
    return clamp(slope, vec2(-4.0), vec2(4.0)) * scale.z / scale.xy;
}

float sampleDirectionalShadow(sampler2D depthMap, vec4 fragPosLightSpace, mat4 clipFromWorld, vec3 normal,
    vec2 tileOrigin, float tileScale, float depthPerTexel) {
    vec3 projCoords = fragPosLightSpace.xyz / fragPosLightSpace.w;
    projCoords = projCoords * 0.5 + 0.5;

    if (projCoords.z < 0.0 || projCoords.z > 1.0 || any(lessThan(projCoords.xy, vec2(0.0))) ||
        any(greaterThan(projCoords.xy, vec2(1.0)))) {
        return 0.0;
    }

    // 以世界纹素为单位增加斜面余量。限制掠射角的斜率，避免偏置从接触边缘拉开阴影。
    float cosine = clamp(dot(normal, normalize(-light.direction)), 0.0, 1.0);
    float slope = min(sqrt(max(1.0 - cosine * cosine, 0.0)) / max(cosine, .1), 4.0);
    float bias = depthPerTexel * (directionalShadowConstantBias + directionalShadowSlopeBias * slope);
    float shadow = 0.0;
    ivec2 extent = textureSize(depthMap, 0);
    vec2 texelSize = 1.0 / vec2(extent);
    vec2 atlasUV = tileOrigin + projCoords.xy * tileScale;
    ivec2 tileFirst = ivec2(tileOrigin * vec2(extent));
    ivec2 tileLast = tileFirst + ivec2(tileScale * vec2(extent)) - ivec2(1);
    ivec2 centerTexel = clamp(ivec2(floor(atlasUV * vec2(extent))), tileFirst, tileLast);
    int radius = clamp(directionalShadowFilterRadius, 0, 2);
    vec2 depthGradient = directionalReceiverDepthGradient(clipFromWorld);
    for (int x = -radius; x <= radius; ++x) {
        for (int y = -radius; y <= radius; ++y) {
            ivec2 tap = centerTexel + ivec2(x, y);
            // 级联不跨瓦片。独立深度图之外的采样沿用无阴影边界。
            if (tileScale < 1.0) {
                tap = clamp(tap, tileFirst, tileLast);
            } else if (any(lessThan(tap, tileFirst)) || any(greaterThan(tap, tileLast))) {
                continue;
            }
            // 接收深度与被读深度必须对应同一纹素中心。越过裁剪面的采样按无遮挡计入核。
            vec2 sampleCenter = (vec2(tap) + .5) * texelSize;
            float receiverDepth = projCoords.z + dot(depthGradient, (sampleCenter - atlasUV) / tileScale);
            if (receiverDepth < 0.0 || receiverDepth > 1.0) continue;
            float storedDepth = texelFetch(depthMap, tap, 0).r;
            shadow += receiverDepth - bias > storedDepth ? 1.0 : 0.0;
        }
    }
    int tapsAcross = 2 * radius + 1;
    return shadow / float(tapsAcross * tapsAcross);
}

float sampleCascadeShadow(int index, vec3 normal) {
    vec2 tileOrigin = vec2(index % 2, index / 2) * .5;
    mat4 clipFromWorld = directionalCascadeClip[index];
    vec4 clip = clipFromWorld * vec4(fs_in.FragPos, 1.0);
    return sampleDirectionalShadow(directionalCascadeAtlas, clip, clipFromWorld, normal,
        tileOrigin, .5, directionalCascadeDepthPerTexel[index]);
}

int findDirectionalCascade(float distance) {
    for (int index = 0; index < directionalCascadeCount; ++index) {
        if (distance <= directionalCascadeEnd[index]) return index;
    }
    return -1;
}

float directionalCascadeWeight(int index, float distance) {
    if (index + 1 >= directionalCascadeCount) return 0.0;
    float endDistance = directionalCascadeEnd[index];
    float blendStart = directionalCascadeBlendStart[index];
    return endDistance > blendStart ? smoothstep(blendStart, endDistance, distance) : 0.0;
}

float directionalReceiverDistance() {
    return -(view * vec4(fs_in.FragPos, 1.0)).z;
}

vec3 directionalCascadeColor() {
    const vec3 colors[4] = vec3[4](vec3(.9, .15, .15), vec3(.15, .9, .15), vec3(.15, .15, .9), vec3(.9, .75, .15));
    float distance = directionalReceiverDistance();
    int index = findDirectionalCascade(distance);
    if (index < 0) return vec3(.1);
    float blend = directionalCascadeWeight(index, distance);
    return blend > 0.0 ? mix(colors[index], colors[index + 1], blend) : colors[index];
}

float DirectionShadow(vec4 fragPosLightSpace, vec3 normal) {
    if (directionalCascadeCount < 2) {
        return sampleDirectionalShadow(shadowMap, fragPosLightSpace, lightSpaceMatrix, normal,
            vec2(0.0), 1.0, directionalShadowDepthPerTexel);
    }

    float distance = directionalReceiverDistance();
    int index = findDirectionalCascade(distance);
    if (index < 0) return 0.0;
    float result = sampleCascadeShadow(index, normal);
    float blend = directionalCascadeWeight(index, distance);
    return blend > 0.0 ? mix(result, sampleCascadeShadow(index + 1, normal), blend) : result;
}

float localDistanceAttenuation(float distance, float range, vec3 coefficients) {
    float attenuationDenom = max(coefficients.x + coefficients.y * distance + coefficients.z * distance * distance, 0.001);
    float fade = clamp(1.0 - pow(distance / range, 4.0), 0.0, 1.0);
    return fade * fade / attenuationDenom;
}

int pointShadowFace(vec3 fromLight) {
    // 选取主轴朝向的面。顺序与 CPU 图集 +X、-X、+Y、-Y、+Z、-Z 一致。
    vec3 absoluteDirection = abs(fromLight);
    if (absoluteDirection.x >= max(absoluteDirection.y, absoluteDirection.z)) return fromLight.x >= 0.0 ? 0 : 1;
    if (absoluteDirection.y >= absoluteDirection.z) return fromLight.y >= 0.0 ? 2 : 3;
    return fromLight.z >= 0.0 ? 4 : 5;
}

float localShadow(int tile, vec3 lightPosition) {
    if (!receiveLocalShadows || tile < 0 || tile >= localShadowClip.length() || localShadowColumns <= 0) return 0.0;
    mat4 clipFromWorld = localShadowClip[tile];
    vec4 clip = clipFromWorld * vec4(fs_in.FragPos, 1.0);
    if (clip.w <= 0.0) return 0.0;
    vec3 projected = clip.xyz / clip.w * .5 + .5;
    if (any(lessThan(projected, vec3(0.0))) || any(greaterThan(projected, vec3(1.0)))) return 0.0;

    ivec2 size = textureSize(localShadowAtlas, 0) / localShadowColumns;
    ivec2 first = ivec2(tile % localShadowColumns, tile / localShadowColumns) * size;
    ivec2 last = first + size - ivec2(1);
    ivec2 center = clamp(first + ivec2(floor(projected.xy * vec2(size))), first, last);
    vec3 clipX = vec3(clipFromWorld[0].x, clipFromWorld[1].x, clipFromWorld[2].x);
    vec3 clipY = vec3(clipFromWorld[0].y, clipFromWorld[1].y, clipFromWorld[2].y);
    vec2 focal = vec2(length(clipX), length(clipY));
    float depthScale = localShadowDepthScale[tile];
    if (any(lessThanEqual(focal, vec2(0.0))) || depthScale <= 0.0) return 0.0;
    vec3 surface = normalize(fs_in.Normal);
    vec3 fromLight = fs_in.FragPos - lightPosition;
    float planeDistance = dot(surface, fromLight);
    vec2 depthGradient = vec2(0.0);
    if (abs(planeDistance) > .05 * length(fromLight)) {
        // 透视深度为 A-B/视距。平面与各纹素射线相交后，倒数视距随瓦片 UV 线性变化。
        depthGradient = -2.0 * depthScale / planeDistance *
            vec2(dot(surface, clipX), dot(surface, clipY)) / (focal * focal);
    }
    // 将四分之一纹素从光源视空间换算成比较深度。透视深度的导数为 B/视距²。
    vec2 samplesPerViewUnit = vec2(size) * focal;
    float viewBias = .5 * clip.w / min(samplesPerViewUnit.x, samplesPerViewUnit.y);
    float bias = depthScale * viewBias / (clip.w * clip.w);
    float occluded = 0.0;
    for (int y = -1; y <= 1; ++y) {
        for (int x = -1; x <= 1; ++x) {
            // 局部光只在分配到的瓦片采样，预算不足的光源仍由前向光照处理。
            ivec2 tap = clamp(center + ivec2(x, y), first, last);
            vec2 sampleCenter = (vec2(tap - first) + .5) / vec2(size);
            float receiverDepth = projected.z + dot(depthGradient, sampleCenter - projected.xy);
            if (receiverDepth < 0.0 || receiverDepth > 1.0) continue;
            float storedDepth = texelFetch(localShadowAtlas, tap, 0).r;
            occluded += receiverDepth - bias > storedDepth ? 1.0 : 0.0;
        }
    }
    return occluded / 9.0;
}
