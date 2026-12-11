#version 420 core
#include "default_lit_blocks.glsl"
#ifdef ENGINE_RIGID_VELOCITY
layout (location = 0) out vec2 SurfaceVelocity;
layout (location = 1) out vec4 VelocityValidity;
#elif defined(ENGINE_NORMAL_ROUGHNESS)
layout (location = 0) out vec4 SurfaceNormalRoughness;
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

struct Point_Light {
    vec3 position;
    vec3 color;
    float intensity;
    float constant;
    float linear;
    float quadratic;
    float range;
};
uniform Point_Light point[8];
uniform int pointLightCount;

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
uniform samplerCube irradianceMap;
uniform samplerCube prefilterMap;
uniform sampler2D brdfLUT;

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
vec3 evaluatePBRLight(vec3 albedo, float metalness, float roughnessValue, vec3 N, vec3 V, vec3 L, vec3 radiance);
float DistributionGGX(vec3 N, vec3 H, float roughnessValue);
float GeometrySchlickGGX(float NdotV, float roughnessValue);
float GeometrySmith(vec3 N, vec3 V, vec3 L, float roughnessValue);
vec3 FresnelSchlick(float cosTheta, vec3 F0);
vec3 FresnelSchlickRoughness(float cosTheta, vec3 F0, float roughnessValue);
vec3 evaluateIBL(vec3 albedo, float metalness, float roughnessValue, float ao, vec3 N, vec3 V);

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

    vec3 color = hasIBL ? evaluateIBL(albedo, metalness, roughnessValue, ao, N, V) : ambientColor * albedo * ao;

    if (light.intensity > 0.0) {
        vec3 L = normalize(-light.direction);
        vec3 radiance = light.color * light.intensity;
        float shadow = receiveShadows ? DirectionShadow(fs_in.FragPosLightSpace, N) : 0.0;
        color += (1.0 - shadow) * evaluatePBRLight(albedo, metalness, roughnessValue, N, V, L, radiance);
    }

    int lightCount = clamp(pointLightCount, 0, point.length());
    for (int i = 0; i < lightCount; ++i) {
        vec3 lightVector = point[i].position - fs_in.FragPos;
        float distance = length(lightVector);
        float range = max(point[i].range, 0.01);
        if (distance > 0.001 && distance < range && point[i].intensity > 0.0) {
            vec3 L = lightVector / distance;
            float attenuationDenom = max(point[i].constant + point[i].linear * distance + point[i].quadratic * distance * distance, 0.001);
            float rangeFade = clamp(1.0 - pow(distance / range, 4.0), 0.0, 1.0);
            rangeFade *= rangeFade;
            vec3 radiance = point[i].color * point[i].intensity * rangeFade / attenuationDenom;
            color += evaluatePBRLight(albedo, metalness, roughnessValue, N, V, L, radiance);
        }
    }

    vec3 emissive = getEmissiveColor();
    color += emissive;
    SceneColor = vec4(color, alpha);
    BloomColor = vec4(emissive, alpha);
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



vec3 evaluatePBRLight(vec3 albedo, float metalness, float roughnessValue, vec3 N, vec3 V, vec3 L, vec3 radiance) {
    vec3 sumVL = V + L;
    if (dot(sumVL, sumVL) < 1e-12) return vec3(0.0);
    vec3 H = normalize(sumVL);
    float NdotL = max(dot(N, L), 0.0);
    float NdotV = max(dot(N, V), 0.0);
    if (NdotL <= 0.0 || NdotV <= 0.0) {
        return vec3(0.0);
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

    return (diffuseBRDF + specularBRDF) * radiance * NdotL;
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

vec3 evaluateIBL(vec3 albedo, float metalness, float roughnessValue, float ao, vec3 N, vec3 V) {
    vec3 F0 = getF0(albedo, metalness);
    float NdotV = max(dot(N, V), 0.0);
    vec3 F = FresnelSchlickRoughness(NdotV, F0, roughnessValue);

    vec3 kS = F;
    vec3 kD = (vec3(1.0) - kS) * (1.0 - metalness);

    vec3 irradiance = texture(irradianceMap, N).rgb;
    vec3 diffuseIBL = irradiance * albedo;

    vec3 R = reflect(-V, N);
    const float MAX_REFLECTION_LOD = 4.0;
    vec3 prefilteredColor = textureLod(prefilterMap, R, roughnessValue * MAX_REFLECTION_LOD).rgb;
    if (hasReflectionMap) {
        prefilteredColor *= texture(reflectionMap, fs_in.TexCoords, materialMipBias).rgb;
    }
    vec2 brdf = texture(brdfLUT, vec2(NdotV, roughnessValue)).rg;
    vec3 specularIBL = prefilteredColor * (F * brdf.x + brdf.y);

    return (kD * diffuseIBL + specularIBL) * ao * iblIntensity;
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
