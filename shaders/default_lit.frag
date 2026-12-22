#version 420 core
#ifdef ENGINE_CLUSTERED_LIGHTS
#extension GL_ARB_shader_storage_buffer_object : require
#include "lighting/cluster_data.glsl"
#include "lighting/cluster_query.glsl"
#endif
#include "default_lit_blocks.glsl"
#include "material_uv.glsl"
#include "lighting/directional_shadow_compare.glsl"
#include "lighting/local_light_radiance.glsl"
#include "lighting/local_shadow_compare.glsl"
#if defined(ENGINE_TRANSPARENT_ANALYTIC_FOG) || defined(ENGINE_TRANSPARENT_FROXEL_FOG)
#include "transparent_fog.glsl"
#endif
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
#ifdef ENGINE_TOON_OUTLINE_CAPTURE
layout (location = 2) out vec4 OutlineNormalWidth;
layout (location = 3) out vec4 OutlineColorDepth;
#endif
#endif

in VS_OUT {
    vec3 FragPos;
    vec3 Normal;
    vec2 TexCoords;
    vec2 TexCoords1;
    vec4 FragPosLightSpace;
    mat3 TBN;
#ifdef ENGINE_RIGID_VELOCITY
    vec4 currentStableClip;
    vec4 previousStableClip;
#endif
} fs_in;

// x 为风格混合量，y 为余弦域半过渡宽度。
uniform vec2 engineSceneStyle;
uniform vec3 engineShadowTint;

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

#if defined(MATERIAL_TOON) && !defined(ENGINE_RIGID_VELOCITY) && !defined(ENGINE_NORMAL_ROUGHNESS) && !defined(ENGINE_REFLECTION_TERMS)
#define ENGINE_TOON_FORWARD
uniform sampler2D toonRamp;
uniform sampler2D toonFaceMask;
#endif

#ifdef ENGINE_TOON_OUTLINE_CAPTURE
uniform vec3 toonOutlineColor;
uniform float toonOutlineWidth;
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
    vec3 baseColorScaleSet;
    vec3 baseColorOffsetRotation;
    vec3 normalScaleSet;
    vec3 normalOffsetRotation;
    vec3 specularScaleSet;
    vec3 specularOffsetRotation;
    vec3 reflectionScaleSet;
    vec3 reflectionOffsetRotation;
    vec3 metallicScaleSet;
    vec3 metallicOffsetRotation;
    vec3 roughnessScaleSet;
    vec3 roughnessOffsetRotation;
    vec3 metallicRoughnessScaleSet;
    vec3 metallicRoughnessOffsetRotation;
    vec3 occlusionScaleSet;
    vec3 occlusionOffsetRotation;
    vec3 emissiveScaleSet;
    vec3 emissiveOffsetRotation;
    float clearcoat;
    float clearcoatRoughness;
#ifdef ENGINE_TOON_FORWARD
    vec3 toonLightColor;
    vec3 toonShadowColor;
    vec3 toonHighlightColor;
    vec3 toonRimColor;
    float toonThreshold;
    float toonFeather;
    float toonHighlightThreshold;
    float toonRimThreshold;
    bool toonHalfLambert;
    bool hasToonRamp;
    bool hasToonFaceMask;
    vec3 toonFaceScaleSet;
    vec3 toonFaceOffsetRotation;
#endif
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
#if defined(MATERIAL_LAKE) || defined(MATERIAL_OUTDOOR_SKY)
#include "outdoor.glsl"
#endif

bool validTransmissionSample(vec4 value, float exitDepth) {
    return value.a == 0.0 || value.a >= exitDepth;
}

vec3 transmissionRadiance(vec4 source, ivec2 pixel, float exitDepth) {
#ifdef ENGINE_TRANSPARENT_GLASS_FOG
    // 不透明快照保持原辐亮度。每个折射样本只加入从玻璃出口到背景的那段雾。
    vec4 fog = fogBehindRefraction(pixel, exitDepth, source.a);
    // 先用有限厚度衰减 HDR 样本，再乘剩余段的透射，避免透射单独下溢而丢失直达光。
    precise vec3 transmitted = source.rgb * exp(-min(fog.a, 80.0));
    if (fog.a > 80.0) {
        transmitted *= exp(-min(fog.a - 80.0, 80.0));
        transmitted *= exp(-max(fog.a - 160.0, 0.0));
    }
    return fog.rgb + transmitted;
#else
    return source.rgb;
#endif
}

vec3 sampleTransmissionBackground(vec4 exitClip, float exitDepth, float depthTolerance) {
    ivec2 extent = textureSize(engineScreenSpaceInput, 0);
    float cutoff = exitDepth - depthTolerance;
    vec2 uv = exitClip.w > 0.0 && !isinf(exitClip.w) ? exitClip.xy / exitClip.w * .5 + .5 : vec2(-1.0);
    if (all(greaterThanEqual(uv, vec2(0.0))) && all(lessThan(uv, vec2(1.0)))) {
        vec2 texel = uv * vec2(extent) - .5;
        ivec2 lower = ivec2(floor(texel));
        vec2 blend = fract(texel);
        vec3 total = vec3(0.0);
        float totalWeight = 0.0;
        for (int y = 0; y < 2; ++y) {
            for (int x = 0; x < 2; ++x) {
                float weight = (x == 0 ? 1.0 - blend.x : blend.x) * (y == 0 ? 1.0 - blend.y : blend.y);
                if (weight == 0.0) continue;
                ivec2 pixel = clamp(lower + ivec2(x, y), ivec2(0), extent - 1);
                vec4 sampleData = texelFetch(engineScreenSpaceInput, pixel, 0);
                // 折射偏移跨过轮廓时跳过出口前的不透明表面，剩余样本重新归一。
                if (!validTransmissionSample(sampleData, cutoff)) continue;
                total += transmissionRadiance(sampleData, pixel, exitDepth) * weight;
                totalWeight += weight;
            }
        }
        if (totalWeight > 0.0) return total / totalWeight;
    }
    ivec2 centerPixel = ivec2(gl_FragCoord.xy);
    vec4 center = texelFetch(engineScreenSpaceInput, centerPixel, 0);
    return validTransmissionSample(center, cutoff) ? transmissionRadiance(center, centerPixel, exitDepth) : vec3(0.0);
}

vec3 applyTransmission(vec3 diffuseLighting, vec3 N, vec3 V, float metalness) {
    vec3 inside = refract(-V, N, 1.0 / transmissionIor);
    float cosineInside = -dot(inside, N);
    if (!(cosineInside > 0.0)) return diffuseLighting;
    // 以平行界面近似玻璃，世界单位法向厚度换算为介质中的行进距离。
    float thickness = min(transmissionThickness, 1000.0);
#if defined(MATERIAL_LAKE) && defined(MATERIAL_OUTDOOR_IBL)
    // 岸边按水底深度缩短光程，深水和屏外背景以材质厚度为上限。
    thickness = min(thickness, lakeDepth(thickness));
#endif
    float path = thickness / max(cosineInside, .05);
    vec4 surfaceView = view * vec4(fs_in.FragPos, 1.0);
    vec4 exitView = surfaceView + view * vec4(inside * path, 0.0);
    float exitDepth = max(-surfaceView.z, -exitView.z);
    float depthTolerance = max(.002, exitDepth * .001);
    vec3 background = sampleTransmissionBackground(projection * exitView, exitDepth, depthTolerance);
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
EnvironmentSpecular evaluateEnvironmentSpecular(vec3 f0, float roughnessValue, vec3 N, vec3 V);

// 无清漆法线贴图时使用插值法线，让底漆颗粒只扰动底层高光。
vec3 coatNormal() {
    vec3 n = normalize(fs_in.Normal);
    return doubleSided && !gl_FrontFacing ? -n : n;
}

float coatWeight(vec3 V) {
    // 折射率 1.5 对应正入射反射率 0.04。
    if (!(clearcoat > 0.0)) return 0.0;
    return clamp(clearcoat, 0.0, 1.0) * FresnelSchlick(abs(dot(coatNormal(), V)), vec3(.04)).r;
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

void addDirectLight(inout PbrLighting total, PbrLighting light) {
    total.diffuse += light.diffuse;
    total.specular += light.specular;
}

struct ToonDerivatives {
    vec3 normal;
    float position;
    float faceBias;
    float faceWidth;
};

#ifdef ENGINE_TOON_FORWARD
float toonBand(float value, float threshold, float derivativeWidth) {
    float halfWidth = max(max(toonFeather, 0.5 * derivativeWidth), 1e-5);
    return smoothstep(threshold - halfWidth, threshold + halfWidth, value);
}

vec3 sampleToonRamp(float score, float width) {
    // 在纹理中心行积分当前像素覆盖的入射分数。基础层和最近过滤的 ramp 也能平滑带边。
    // 限制到首尾纹素中心，避免重复寻址把两个端点混合。
    int columns = textureSize(toonRamp, 0).x;
    float inset = 0.5 / float(columns);
    if (columns == 1 || width <= 1e-5) {
        float u = mix(inset, 1.0 - inset, clamp(score, 0.0, 1.0));
        return clamp(textureLod(toonRamp, vec2(u, 0.5), 0.0).rgb, 0.0, 1.0);
    }
    const int samples = 12;
    vec3 sum = vec3(0.0);
    for (int i = 0; i < samples; ++i) {
        float offset = (float(i) + 0.5) / float(samples) - 0.5;
        float sampleScore = clamp(score + offset * width, 0.0, 1.0);
        float u = mix(inset, 1.0 - inset, sampleScore);
        sum += clamp(textureLod(toonRamp, vec2(u, 0.5), 0.0).rgb, 0.0, 1.0);
    }
    return sum / float(samples);
}
#endif

PbrLighting evaluateDirectLight(vec3 albedo, float metalness, float roughnessValue, vec3 N, vec3 V, vec3 L,
    vec3 radiance, float visibility, ToonDerivatives derivatives, float inverseLightDistance) {
#ifdef ENGINE_TOON_FORWARD
    float facing = dot(N, L);
    float score = toonHalfLambert ? 0.5 * facing + 0.5 : max(facing, 0.0);
    score += derivatives.faceBias;
    float lightWidth = dot(derivatives.normal, abs(L)) + derivatives.position * inverseLightDistance;
    float bandWidth = lightWidth * (toonHalfLambert ? 0.5 : 1.0) + derivatives.faceWidth;
    vec3 bands = hasToonRamp ? sampleToonRamp(score, bandWidth) :
        vec3(toonBand(clamp(score, 0.0, 1.0), toonThreshold, bandWidth));
    vec3 halfVector = V + L;
    float gloss = dot(halfVector, halfVector) > 1e-6 ? max(dot(N, normalize(halfVector)), 0.0) : 0.0;
    float highlight = toonBand(gloss, toonHighlightThreshold, lightWidth) * smoothstep(0.0, 0.04, facing);
    vec3 diffuse = albedo * mix(toonShadowColor, toonLightColor, bands * visibility) * radiance;
    return PbrLighting(diffuse, toonHighlightColor * (highlight * visibility) * radiance);
#else
    PbrLighting result = evaluatePBRLight(albedo, metalness, roughnessValue, N, V, L, radiance * visibility);
    if (engineSceneStyle.x > 0.0) {
        // 保留光源可见性、距离衰减和菲涅耳。重映射漫反射的余弦响应，并压低粗糙非金属的直接高光。
        float cosine = max(dot(N, L), 0.0);
        float footprint = dot(abs(L), derivatives.normal) + derivatives.position * inverseLightDistance;
        float width = max(max(engineSceneStyle.y, .5 * footprint), .001);
        float lightBand = smoothstep(.19 - width, .19 + width, cosine);
        float brightBand = smoothstep(.72 - width, .72 + width, cosine);
        float painted = .52 * cosine + .29 * lightBand + .19 * brightBand;
        float response = painted * smoothstep(0.0, .14, cosine);
        vec3 sunny = vec3(1.12, 1.025, .89) * response / max(cosine, .001);
        result.diffuse *= mix(vec3(1.0), sunny, engineSceneStyle.x);
        result.specular *= 1.0 - engineSceneStyle.x * .65 * (1.0 - metalness) * roughnessValue;
    }
    return result;
#endif
}

PbrLighting evaluateLocalLight(vec3 albedo, float metalness, float roughnessValue, vec3 N, vec3 V,
    vec4 positionRange, vec4 colorIntensity, vec4 attenuationInnerCos, vec4 directionOuterCos,
    int shadowTile, bool isSpot, ToonDerivatives derivatives) {
    vec3 toLight = positionRange.xyz - fs_in.FragPos;
    float distance = length(toLight);
    float range = isSpot ? positionRange.w : max(positionRange.w, 0.01);
    if (!(distance > 0.001 && distance < range && colorIntensity.w > 0.0)) return PbrLighting(vec3(0.0), vec3(0.0));
    vec3 L = toLight / distance;
    float cone = 1.0;
    if (isSpot) {
        cone = localConeAttenuation(dot(-L, directionOuterCos.xyz), directionOuterCos.w, attenuationInnerCos.w);
        if (cone == 0.0) return PbrLighting(vec3(0.0), vec3(0.0));
    } else if (shadowTile >= 0) {
        shadowTile += pointShadowFace(-toLight);
    }
    vec3 radiance = colorIntensity.rgb * colorIntensity.w * cone * localDistanceAttenuation(distance, range, attenuationInnerCos.xyz);
    float shadow = localShadow(shadowTile, positionRange.xyz);
    return evaluateDirectLight(albedo, metalness, roughnessValue, N, V, L, radiance, 1.0 - shadow, derivatives, 1.0 / distance);
}

#ifdef ENGINE_CLUSTERED_LIGHTS
uvec2 fragmentLightSpan() {
    float depth = -(cluster.viewFromWorld * vec4(fs_in.FragPos, 1.0)).z;
    return clusterLightSpan(gl_FragCoord.xy, depth);
}
#endif

#ifdef MATERIAL_TERRAIN_DETAIL
// 世界坐标单位为米。用相邻格点的平滑插值打散色块，像素足迹超过格距时回归平均值。
float terrainWash(vec2 p, float footprint) {
    vec2 t = fract(p);
    t = t*t*(3.0 - 2.0*t);
    vec2 cell = mod(floor(p), 289.0);
    vec4 seed = mod(cell.x + vec4(0.0, 1.0, 0.0, 1.0), 289.0);
    seed = mod((34.0 * seed + 1.0) * seed, 289.0);
    seed = mod(seed + cell.y + vec4(0.0, 0.0, 1.0, 1.0), 289.0);
    vec4 value = fract(mod((34.0 * seed + 1.0) * seed, 289.0) / 41.0);
    float wash = mix(mix(value.x, value.y, t.x), mix(value.z, value.w, t.x), t.y);
    return (wash - .5) * (1.0 - smoothstep(.36, 1.2, footprint));
}

vec3 terrainTint(vec3 base, vec3 p, vec3 normal, float footprint) {
    float upward = smoothstep(.28, .86, normal.y);
    float grass = upward * smoothstep(.01, .12, base.g - max(base.r, base.b));
    // 草坡以平面色斑为主，崖壁按高度叠加倾斜岩层，使用同一低频扰动连接两者。
    vec2 plane = p.xz + p.y * vec2(.29, -.37);
    float broad = terrainWash(plane * .117, footprint * .14);
    float fleck = terrainWash(plane * .74 + 3.6 * broad, footprint * 1.15);
    float brush = terrainWash(plane * 2.9 + fleck, footprint * 3.6);
    float sunlit = smoothstep(-.19, .27, broad + .61 * fleck + .31 * brush);
    vec3 meadow = mix(vec3(.61, .81, 1.12), vec3(1.23, 1.09, .76), sunlit);
    float strata = terrainWash(vec2(dot(p.xz, vec2(.06, -.09)), p.y * .93 + broad), footprint);
    vec3 rock = vec3(1.0 + .34 * broad + .23 * fleck + .39 * strata);
    rock *= mix(vec3(.82, .94, 1.09), vec3(1.05, 1.01, .96), upward);
    return mix(rock, meadow, grass);
}
#endif

#ifdef MATERIAL_FOLIAGE_LIGHTING
// 共用图集里树干和枝条保留原光照。绿色占比只控制包裹漫反射和朝向日光时的透亮边缘。
vec3 foliageLight(vec3 base, vec3 N, vec3 V, vec3 L) {
    float leaves = smoothstep(.015, .115, base.g - max(base.r, base.b));
    float nl = dot(N, L);
    float wrap = max((nl + .55) / 1.55, 0.0) - max(nl, 0.0);
    float through = pow(max(0.0, dot(-V, L)), 4.0) * max(-nl, 0.0);
    return leaves * base * vec3(1.48, 1.02, .48) * (.31 * wrap + .48 * through);
}
#endif

void main() {
#ifndef ENGINE_RIGID_VELOCITY
    // 在遮罩丢弃片元前求导，避免相邻片元走不同分支。
    vec3 N = getNormal();
    if (doubleSided && !gl_FrontFacing) N = -N;
#endif
#ifdef ENGINE_TOON_FORWARD
    float faceBias = hasToonFaceMask ?
        texture(toonFaceMask, materialUV(fs_in.TexCoords, fs_in.TexCoords1, toonFaceScaleSet, toonFaceOffsetRotation), materialMipBias).r - 0.5 : 0.0;
    // 局部和聚类光在相邻片元可走不同分支。进入灯光循环或遮罩丢弃前求屏幕导数。
    ToonDerivatives derivatives = ToonDerivatives(fwidth(N), length(fwidth(fs_in.FragPos)), faceBias, fwidth(faceBias));
#elif !defined(ENGINE_RIGID_VELOCITY) && !defined(ENGINE_NORMAL_ROUGHNESS) && !defined(ENGINE_REFLECTION_TERMS)
    ToonDerivatives derivatives = ToonDerivatives(vec3(0.0), 0.0, 0.0, 0.0);
    if (engineSceneStyle.x > 0.0) {
        derivatives.normal = fwidth(N);
        derivatives.position = length(fwidth(fs_in.FragPos));
    }
#endif
    float alpha = opacity * (hasDiffuseMap ? texture(diffuseMap, materialUV(fs_in.TexCoords, fs_in.TexCoords1, baseColorScaleSet, baseColorOffsetRotation), materialMipBias).a : 1.0);
    if (alphaMode == 1 && alpha < alphaCutoff) discard;
#ifdef ENGINE_TOON_OUTLINE_CAPTURE
    // 只有通过不透明深度测试并实际写颜色的片元才写轮廓。使用几何法线，忽略法线贴图细节。
    vec3 outlineNormal = normalize(mat3(view) * fs_in.Normal);
    if (doubleSided && !gl_FrontFacing) outlineNormal = -outlineNormal;
    OutlineNormalWidth = vec4(outlineNormal, toonOutlineWidth);
    OutlineColorDepth = vec4(toonOutlineColor, gl_FragCoord.z);
#endif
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
#ifdef MATERIAL_TOON
    // Toon 的环境项只有漫反射和边缘光。SSR 无需替换 Toon 表面的探针镜面项。
    SurfaceProbeSpecular = vec4(0.0);
    SurfaceReflectionResponse = vec4(0.0);
#else
    vec3 V = normalize(viewPos - fs_in.FragPos);
    vec3 f0 = getF0(getBaseColor(), getMetallic());
    EnvironmentSpecular specular = evaluateEnvironmentSpecular(f0, roughnessValue, N, V);
    // 材质 AO 同时作用于已有探针照明和替换它的屏幕镜面光。
    // 单条 SSR 光线只替换底层探针，保留清漆用自身法线与粗糙度计算的环境反射。
    float scale = getAmbientOcclusion() * (hasIBL ? iblIntensity : 1.0) * (1.0 - coatWeight(V));
    SurfaceProbeSpecular = vec4(specular.probe * scale, 0.0);
    SurfaceReflectionResponse = vec4(specular.response * scale, 0.0);
#endif
#else
    if (alphaMode != 2) alpha = 1.0;
    // 不透明和裁剪表面只贡献发光 RGB。混合表面即使完全不透光，也没有自己的刚体速度。
    float transparentCoverage = alphaMode == 2 ? clamp(alpha, 0.0, 1.0) : 0.0;
    if (visualizeDirectionalCascades) {
        SceneColor = vec4(directionalCascadeColor(), alpha);
        BloomColor = vec4(0.0, 0.0, 0.0, transparentCoverage);
        return;
    }
    vec3 albedo = getBaseColor();
    vec3 V = normalize(viewPos - fs_in.FragPos);
#ifdef MATERIAL_OUTDOOR_SKY
    SceneColor = vec4(outdoorSky(-V), 1.0);
    BloomColor = vec4(0.0);
    return;
#endif
#ifdef MATERIAL_LAKE
    N = lakeNormal(fs_in.FragPos);
#endif
    float metalness = getMetallic();
    float ao = getAmbientOcclusion();

#ifdef ENGINE_TOON_FORWARD
    vec3 ambient = hasIBL ? texture(irradianceMap, N).rgb * ambientColor : ambientColor;
    float rimScore = 1.0 - clamp(dot(N, V), 0.0, 1.0);
    float rimWidth = dot(derivatives.normal, abs(V)) + derivatives.position / max(length(viewPos - fs_in.FragPos), 0.001);
    PbrLighting indirect = PbrLighting(ambient * albedo, toonRimColor * toonBand(rimScore, toonRimThreshold, rimWidth));
#else
    PbrLighting indirect = hasIBL ? evaluateIBL(albedo, metalness, roughnessValue, N, V)
        : PbrLighting(ambientColor * albedo, vec3(0.0));
    indirect.diffuse *= mix(vec3(1.0), engineShadowTint, engineSceneStyle.x);
#endif
    if (hasEngineScreenSpaceAo) indirect.diffuse *= texelFetch(engineScreenSpaceInput, ivec2(gl_FragCoord.xy), 0).r;
    // 材质 AO 继续作用于两项环境光照。分出的漫反射与镜面项可独立参与屏幕空间合成。
    float indirectScale = ao * (hasIBL ? iblIntensity : 1.0);
    PbrLighting direct = PbrLighting(vec3(0.0), vec3(0.0));

    if (light.intensity > 0.0) {
        vec3 L = normalize(-light.direction);
        vec3 radiance = light.color * light.intensity;
        float shadow = receiveShadows ? DirectionShadow(fs_in.FragPosLightSpace, N) : 0.0;
        addDirectLight(direct, evaluateDirectLight(albedo, metalness, roughnessValue, N, V, L, radiance, 1.0 - shadow, derivatives, 0.0));
#ifdef MATERIAL_FOLIAGE_LIGHTING
        if (engineSceneStyle.x > 0.0)
            direct.diffuse += foliageLight(albedo, N, V, L) * radiance * (1.0 - shadow) *
                ((1.0 - metalness) * engineSceneStyle.x);
#endif
    }

#ifdef ENGINE_CLUSTERED_LIGHTS
    uvec2 span = fragmentLightSpan();
    for (uint i = 0u; i < span.y; ++i) {
        LocalLightData entry = clusterLights.values[clusterIndices.values[span.x + i]];
        addDirectLight(direct, evaluateLocalLight(albedo, metalness, roughnessValue, N, V, entry.positionRange, entry.colorIntensity,
            entry.attenuationInnerCos, entry.directionOuterCos, entry.firstShadowTile, entry.kind != 0, derivatives));
    }
#else
    int lightCount = clamp(pointLightCount, 0, point.length());
    for (int i = 0; i < lightCount; ++i) {
        Point_Light entry = point[i];
        addDirectLight(direct, evaluateLocalLight(albedo, metalness, roughnessValue, N, V, vec4(entry.position, entry.range),
            vec4(entry.color, entry.intensity), vec4(entry.constant, entry.linear, entry.quadratic, 0.0),
            vec4(0.0), entry.firstShadowTile, false, derivatives));
    }
    int spots = clamp(spotLightCount, 0, spot.length());
    for (int i = 0; i < spots; ++i) {
        Spot_Light entry = spot[i];
        addDirectLight(direct, evaluateLocalLight(albedo, metalness, roughnessValue, N, V, vec4(entry.position, entry.range),
            vec4(entry.color, entry.intensity), vec4(entry.attenuation, entry.innerCos),
            vec4(entry.direction, entry.outerCos), entry.shadowTile, true, derivatives));
    }
#endif

    vec3 emissive = getEmissiveColor();
    vec3 diffuseLighting = direct.diffuse + indirect.diffuse * indirectScale;
#ifdef MATERIAL_TERRAIN_DETAIL
    // 只调制漫反射。镜面 F0 和反射替换阶段仍使用同一份原始底色。
    if (engineSceneStyle.x > 0.0)
        diffuseLighting *= mix(vec3(1.0), terrainTint(albedo, fs_in.FragPos, N, derivatives.position), engineSceneStyle.x);
#endif
    vec3 specularLighting = direct.specular + indirect.specular * indirectScale;
    if (hasEngineTransmissionInput && transmission > 0.0) diffuseLighting = applyTransmission(diffuseLighting, N, V, metalness);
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
#if defined(ENGINE_TRANSPARENT_ANALYTIC_FOG) || defined(ENGINE_TRANSPARENT_FROXEL_FOG)
    // 透明表面的光沿自己的视线深度着雾，随后与已经着雾的目标按覆盖率混合。
    vec4 fragmentFog = fogAtTransparentFragment(ivec2(gl_FragCoord.xy), fs_in.FragPos);
    rgb = fragmentFog.rgb + fragmentFog.a * rgb;
    emissive *= fragmentFog.a;
#endif
#ifdef ENGINE_WEIGHTED_TRANSPARENCY
    float coverage = clamp(alpha, 0.0, 1.0);
    // 适合粒子的小范围重叠。权重由覆盖率决定，颜色和泛光使用同一归一化分母。
    float contribution = coverage * max(.01, coverage * coverage);
    SceneColor = vec4(rgb * contribution, contribution);
    // 累加 −log(1−opacity) 后再取 exp(−累加值)，等同于各层透过率连乘。
    BloomColor = vec4(emissive * contribution, -log(max(1.0 - coverage, .000001)));
#else
    SceneColor = vec4(rgb, alpha);
    BloomColor = vec4(emissive, transparentCoverage);
#endif
#endif
#endif
}

vec3 getBaseColor() {
    vec3 baseColor = diffuseColor;
    if (hasDiffuseMap) {
        baseColor *= texture(diffuseMap, materialUV(fs_in.TexCoords, fs_in.TexCoords1, baseColorScaleSet, baseColorOffsetRotation), materialMipBias).rgb;
    }
    return baseColor;
}

vec3 getNormal() {
#ifdef MATERIAL_NORMAL_MAP
    if (hasNormalMap) {
        vec2 uv = materialUV(fs_in.TexCoords, fs_in.TexCoords1, normalScaleSet, normalOffsetRotation);
        vec3 tangentNormal = texture(normalMap, uv, materialMipBias).rgb * 2.0 - 1.0;
        tangentNormal.xy *= normalScale;
        vec3 N = normalize(fs_in.Normal);
        vec3 T = normalize(fs_in.TBN[0] - N * dot(N, fs_in.TBN[0]));
        float signB = dot(cross(N, T), fs_in.TBN[1]) < 0.0 ? -1.0 : 1.0;
        // 导入切线对应 UV0。更换 UV 集或改变坐标方向时从世界位置与实际 UV 导数恢复基。
        if (normalScaleSet.z > 0.5 || normalOffsetRotation.z != 0.0 || any(lessThanEqual(normalScaleSet.xy, vec2(0)))) {
            vec2 dx = dFdx(uv), dy = dFdy(uv);
            float det = dx.x * dy.y - dx.y * dy.x;
            if (det == 0.0) return N;
            vec3 px = dFdx(fs_in.FragPos), py = dFdy(fs_in.FragPos);
            vec3 t = (px * dy.y - py * dx.y) * sign(det);
            vec3 b = (py * dx.x - px * dy.x) * sign(det);
            t -= N * dot(t, N);
            if (!(dot(t, t) > 0.0)) return N;
            T = normalize(t);
            signB = dot(cross(N, T), b) < 0.0 ? -1.0 : 1.0;
        }
        return normalize(mat3(T, cross(N, T) * signB, N) * tangentNormal);
    }
#endif
    return normalize(fs_in.Normal);
}

float getMetallic() {
    float value = metallic;
    if (hasMetallicRoughnessMap) {
        value *= texture(metallicRoughnessMap, materialUV(fs_in.TexCoords, fs_in.TexCoords1, metallicRoughnessScaleSet, metallicRoughnessOffsetRotation), materialMipBias).b;
    }
    else if (hasMetallicMap) {
        value *= texture(metallicMap, materialUV(fs_in.TexCoords, fs_in.TexCoords1, metallicScaleSet, metallicOffsetRotation), materialMipBias).r;
    }
    return clamp(value, 0.0, 1.0);
}

float getRoughness() {
    float value = roughness;
    if (hasMetallicRoughnessMap) {
        value *= texture(metallicRoughnessMap, materialUV(fs_in.TexCoords, fs_in.TexCoords1, metallicRoughnessScaleSet, metallicRoughnessOffsetRotation), materialMipBias).g;
    }
    else if (hasRoughnessMap) {
        value *= texture(roughnessMap, materialUV(fs_in.TexCoords, fs_in.TexCoords1, roughnessScaleSet, roughnessOffsetRotation), materialMipBias).r;
    }
    return clamp(value, 0.04, 1.0);
}

float getAmbientOcclusion() {
    if (hasAoMap) {
        return mix(1.0, texture(aoMap, materialUV(fs_in.TexCoords, fs_in.TexCoords1, occlusionScaleSet, occlusionOffsetRotation), materialMipBias).r, occlusionStrength);
    }
    return 1.0;
}

vec3 getEmissiveColor() {
    if (hasEmissiveMap) {
        return texture(emissiveMap, materialUV(fs_in.TexCoords, fs_in.TexCoords1, emissiveScaleSet, emissiveOffsetRotation), materialMipBias).rgb * emissiveColor;
    }
    return emissiveColor;
}

vec3 getF0(vec3 albedo, float metalness) {

    vec3 dielectricF0 = vec3(0.04);

    if (usesSpecularGlossinessWorkflow) {
        dielectricF0 = specularColor;
        if (hasSpecularMap) {
            dielectricF0 *= texture(specularMap, materialUV(fs_in.TexCoords, fs_in.TexCoords1, specularScaleSet, specularOffsetRotation), materialMipBias).rgb;
        }
        dielectricF0 = clamp(dielectricF0, vec3(0.0), vec3(1.0));
    }

    return mix(dielectricF0, albedo, metalness);

}



PbrLighting evaluatePBRLight(vec3 albedo, float metalness, float roughnessValue, vec3 N, vec3 V, vec3 L, vec3 radiance) {
    vec3 sumVL = V + L;
    if (dot(sumVL, sumVL) < 1e-12) return PbrLighting(vec3(0.0), vec3(0.0));
    vec3 H = normalize(sumVL);
    float cosine = dot(N, V) > 0.0 ? max(dot(N, L), 0.0) : 0.0;
    vec3 F = FresnelSchlick(max(dot(H, V), 0.0), getF0(albedo, metalness));
    vec3 diffuse = (1.0 - F) * (1.0 - metalness) * albedo * (cosine / PI);
    vec3 specular = F * specularResponse(N, V, L, H, roughnessValue);
    if (clearcoat > 0.0) {
        float coat = specularResponse(coatNormal(), V, L, H, coatRoughness());
        specular = mix(specular, vec3(coat), coatWeight(V));
    }
    return PbrLighting(diffuse * radiance, specular * radiance);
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

PbrLighting evaluateIBL(vec3 albedo, float metalness, float roughnessValue, vec3 N, vec3 V) {
    vec3 f0 = getF0(albedo, metalness);
    vec3 fresnel = FresnelSchlickRoughness(max(dot(N, V), 0.0), f0, roughnessValue);
    vec3 diffuseWeight = (vec3(1.0) - fresnel) * (1.0 - metalness);
    vec3 diffuse = texture(irradianceMap, N).rgb * albedo;
    EnvironmentSpecular specular = evaluateEnvironmentSpecular(f0, roughnessValue, N, V);
    if (clearcoat > 0.0) {
        // F0 取 1 得到积分的 A+B，仅保留几何可见性。菲涅耳由层间权重统一计算。
        vec3 coat = sampleProbe(vec3(1.0), coatRoughness(), coatNormal(), V).probe;
        specular.probe = mix(specular.probe, coat, coatWeight(V));
    }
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
    // 以世界纹素为单位增加斜面余量。限制掠射角的斜率，避免偏置从接触边缘拉开阴影。
    float cosine = clamp(dot(normal, normalize(-light.direction)), 0.0, 1.0);
    float slope = min(sqrt(max(1.0 - cosine * cosine, 0.0)) / max(cosine, .1), 4.0);
    float bias = depthPerTexel * (directionalShadowConstantBias + directionalShadowSlopeBias * slope);
    return directionalShadowPcf(depthMap, fragPosLightSpace, tileOrigin, tileScale, bias, directionalShadowFilterRadius,
        directionalReceiverDepthGradient(clipFromWorld));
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

float localShadow(int tile, vec3 lightPosition) {
    if (!receiveLocalShadows || tile < 0 || tile >= localShadowClip.length() || localShadowColumns <= 0) return 0.0;
    return localShadowOcclusion(localShadowAtlas, localShadowColumns, tile, localShadowClip[tile], localShadowDepthScale[tile],
        fs_in.FragPos, fs_in.FragPos - lightPosition, normalize(fs_in.Normal));
}
