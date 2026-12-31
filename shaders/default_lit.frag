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
#ifdef ENGINE_NORMAL_ROUGHNESS
layout (location = 2) out vec4 SurfaceNormalRoughness;
#endif
#elif defined(ENGINE_REFLECTION_TERMS)
layout (location = 0) out vec4 SurfaceProbeSpecular;
layout (location = 1) out vec4 SurfaceReflectionResponse;
#ifdef ENGINE_NORMAL_ROUGHNESS
layout (location = 2) out vec4 SurfaceNormalRoughness;
#endif
#elif defined(ENGINE_NORMAL_ROUGHNESS)
layout (location = 0) out vec4 SurfaceNormalRoughness;
#else
#define ENGINE_FORWARD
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
#ifdef ENGINE_FORWARD
uniform sampler2D engineScreenSpaceInput;
uniform bool hasEngineScreenSpaceAo;
uniform bool hasEngineTransmissionInput;
#endif

#if defined(ENGINE_FORWARD) && defined(MATERIAL_TOON)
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

struct Surface {
    vec3 albedo;
    vec3 normal;
    vec3 viewDir;
    float metalness;
    float roughness;
    vec3 f0;
};

struct Lighting {
    vec3 diffuse;
    vec3 specular;
};

#include "surface_weather.glsl"
#include "lighting/material_inputs.glsl"
#include "lighting/pbr.glsl"

#ifdef ENGINE_FORWARD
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

vec3 sampleTransmissionBackground(vec2 uv, float exitDepth, float depthTolerance) {
    ivec2 extent = textureSize(engineScreenSpaceInput, 0);
    float cutoff = exitDepth - depthTolerance;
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
    vec4 exitClip = projection * exitView;
    bool projected = exitClip.w > 0.0 && !isinf(exitClip.w);
    vec2 uv = projected ? exitClip.xy / exitClip.w * .5 + .5 : vec2(-1.0);
    float backgroundWeight = 1.0;
#ifdef MATERIAL_LAKE
    // 屏外缺失的湖底用局部水色近似。保留吸收光程，不能直接切到未折射的岸线。
    backgroundWeight = lakeRefractionWeight(uv, vec2(textureSize(engineScreenSpaceInput, 0)));
#endif
    vec3 background = diffuseLighting;
    if (backgroundWeight > 0.0) {
        vec3 sampleColor = sampleTransmissionBackground(uv, exitDepth, depthTolerance);
        background = mix(diffuseLighting, sampleColor, backgroundWeight);
    }
    vec3 transmitted = background * exp(-transmissionAbsorption * path);
    float iorRatio = (transmissionIor - 1.0) / (transmissionIor + 1.0);
    float fresnel = transmissionIor > 1.0 ? FresnelSchlick(max(dot(N, V), 0.0), vec3(iorRatio * iorRatio)).r : 0.0;
    // 反射份额已由原镜面 BRDF 加权。透射只替换漫反射，出射光另乘界面透射率。
    float transmittedFraction = transmission * (1.0 - metalness);
    return mix(diffuseLighting, transmitted * (1.0 - fresnel), transmittedFraction);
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

float directionalShadow(vec4 fragPosLightSpace, vec3 normal) {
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

// 片元的屏幕覆盖范围。光源循环和遮罩丢弃可能使相邻片元分支不同，必须提前求导。
struct LightFootprint {
    vec3 normal;
    float position;
    float faceBias;
    float faceWidth;
};

LightFootprint lightFootprint(vec3 N) {
#ifdef ENGINE_TOON_FORWARD
    float bias = 0.0;
    if (hasToonFaceMask) {
        vec2 uv = materialUV(fs_in.TexCoords, fs_in.TexCoords1, toonFaceScaleSet, toonFaceOffsetRotation);
        bias = texture(toonFaceMask, uv, materialMipBias).r - 0.5;
    }
    return LightFootprint(fwidth(N), length(fwidth(fs_in.FragPos)), bias, fwidth(bias));
#else
    if (engineSceneStyle.x > 0.0)
        return LightFootprint(fwidth(N), length(fwidth(fs_in.FragPos)), 0.0, 0.0);
    return LightFootprint(vec3(0.0), 0.0, 0.0, 0.0);
#endif
}

#include "lighting/illustrated.glsl"
#ifdef ENGINE_TOON_FORWARD
#include "lighting/toon.glsl"
#endif

Lighting evaluateDirectLight(Surface surface, vec3 L, vec3 radiance, float visibility,
    LightFootprint footprint, float inverseLightDistance) {
    float lightWidth = dot(footprint.normal, abs(L)) + footprint.position * inverseLightDistance;
#ifdef ENGINE_TOON_FORWARD
    return evaluateToonLight(surface, L, radiance, visibility, footprint, lightWidth);
#else
    Lighting result = evaluatePBRLight(surface, L, radiance * visibility);
    if (engineSceneStyle.x > 0.0) applyIllustratedStyle(result, surface, L, lightWidth);
    return result;
#endif
}

void addDirectLight(inout Lighting total, Lighting light) {
    total.diffuse += light.diffuse;
    total.specular += light.specular;
}

Lighting evaluateLocalLight(Surface surface, LightFootprint footprint,
    vec4 positionRange, vec4 colorIntensity, vec4 attenuationInnerCos, vec4 directionOuterCos,
    int shadowTile, bool isSpot) {
    vec3 toLight = positionRange.xyz - fs_in.FragPos;
    float distance = length(toLight);
    float range = isSpot ? positionRange.w : max(positionRange.w, 0.01);
    if (!(distance > 0.001 && distance < range && colorIntensity.w > 0.0)) return Lighting(vec3(0.0), vec3(0.0));
    vec3 L = toLight / distance;
    float cone = 1.0;
    if (isSpot) {
        cone = localConeAttenuation(dot(-L, directionOuterCos.xyz), directionOuterCos.w, attenuationInnerCos.w);
        if (cone == 0.0) return Lighting(vec3(0.0), vec3(0.0));
    } else if (shadowTile >= 0) {
        shadowTile += pointShadowFace(-toLight);
    }
    vec3 radiance = colorIntensity.rgb * colorIntensity.w * cone * localDistanceAttenuation(distance, range, attenuationInnerCos.xyz);
    float shadow = localShadow(shadowTile, positionRange.xyz);
    return evaluateDirectLight(surface, L, radiance, 1.0 - shadow, footprint, 1.0 / distance);
}

#ifdef ENGINE_CLUSTERED_LIGHTS
uvec2 fragmentLightSpan() {
    float depth = -(cluster.viewFromWorld * vec4(fs_in.FragPos, 1.0)).z;
    return clusterLightSpan(gl_FragCoord.xy, depth);
}
#endif

Lighting directLighting(Surface surface, LightFootprint footprint) {
    Lighting direct = Lighting(vec3(0.0), vec3(0.0));

    if (light.intensity > 0.0) {
        vec3 L = normalize(-light.direction);
        vec3 radiance = light.color * light.intensity;
        float shadow = receiveShadows ? directionalShadow(fs_in.FragPosLightSpace, surface.normal) : 0.0;
        addDirectLight(direct, evaluateDirectLight(surface, L, radiance, 1.0 - shadow, footprint, 0.0));
#ifdef MATERIAL_FOLIAGE_LIGHTING
        if (engineSceneStyle.x > 0.0)
            direct.diffuse += foliageLight(surface.albedo, surface.normal, surface.viewDir, L) * radiance * (1.0 - shadow) *
                ((1.0 - surface.metalness) * engineSceneStyle.x);
#endif
    }

#ifdef ENGINE_CLUSTERED_LIGHTS
    uvec2 span = fragmentLightSpan();
    for (uint i = 0u; i < span.y; ++i) {
        LocalLightData entry = clusterLights.values[clusterIndices.values[span.x + i]];
        addDirectLight(direct, evaluateLocalLight(surface, footprint, entry.positionRange, entry.colorIntensity,
            entry.attenuationInnerCos, entry.directionOuterCos, entry.firstShadowTile, entry.kind != 0));
    }
#else
    int lightCount = clamp(pointLightCount, 0, point.length());
    for (int i = 0; i < lightCount; ++i) {
        Point_Light entry = point[i];
        addDirectLight(direct, evaluateLocalLight(surface, footprint, vec4(entry.position, entry.range),
            vec4(entry.color, entry.intensity), vec4(entry.constant, entry.linear, entry.quadratic, 0.0),
            vec4(0.0), entry.firstShadowTile, false));
    }
    int spots = clamp(spotLightCount, 0, spot.length());
    for (int i = 0; i < spots; ++i) {
        Spot_Light entry = spot[i];
        addDirectLight(direct, evaluateLocalLight(surface, footprint, vec4(entry.position, entry.range),
            vec4(entry.color, entry.intensity), vec4(entry.attenuation, entry.innerCos),
            vec4(entry.direction, entry.outerCos), entry.shadowTile, true));
    }
#endif
    return direct;
}

Lighting indirectLighting(Surface surface, LightFootprint footprint) {
#ifdef ENGINE_TOON_FORWARD
    Lighting indirect = evaluateToonAmbient(surface, footprint);
#else
    Lighting indirect = hasIBL ? evaluateIBL(surface) : Lighting(ambientColor * surface.albedo, vec3(0.0));
    indirect.diffuse *= mix(vec3(1.0), engineShadowTint, engineSceneStyle.x);
#endif
    if (hasEngineScreenSpaceAo) indirect.diffuse *= texelFetch(engineScreenSpaceInput, ivec2(gl_FragCoord.xy), 0).r;
    return indirect;
}
#endif

#ifdef ENGINE_NORMAL_ROUGHNESS
vec4 encodeNormalRoughness(vec3 N, float roughness) {
    // 投影到八面体表面，将下半球折到方形的四角。零分量选正侧，使负 Z 极点可逆。
    float normalL1 = abs(N.x) + abs(N.y) + abs(N.z);
    if (!(normalL1 > 0.0) || isinf(normalL1) || isnan(roughness)) {
        return vec4(0.0);
    }
    vec2 oct = N.xy / normalL1;
    if (N.z < 0.0) oct = (1.0 - abs(oct.yx)) * mix(vec2(-1.0), vec2(1.0), greaterThanEqual(oct, vec2(0.0)));
    return vec4(oct * 0.5 + 0.5, roughness, 1.0);
}
#endif

void main() {
#if !defined(ENGINE_RIGID_VELOCITY) || defined(ENGINE_NORMAL_ROUGHNESS)
    // 在遮罩丢弃片元前求导，避免相邻片元走不同分支。
    vec3 N = getNormal();
    if (doubleSided && !gl_FrontFacing) N = -N;
    vec2 mr = sampleMetallicRoughness();
#endif
    vec4 base = sampleBaseColor();
#if !defined(ENGINE_RIGID_VELOCITY) || defined(ENGINE_NORMAL_ROUGHNESS)
    applySurfaceWeather(base.rgb, N, mr);
#endif
#ifdef ENGINE_FORWARD
    LightFootprint footprint = lightFootprint(N);
#endif
    float alpha = base.a;
    if (alphaMode == 1 && alpha < alphaCutoff) discard;
#ifdef ENGINE_NORMAL_ROUGHNESS
    SurfaceNormalRoughness = encodeNormalRoughness(N, mr.y);
#if !defined(ENGINE_REFLECTION_TERMS) && !defined(ENGINE_RIGID_VELOCITY)
    return;
#endif
#endif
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
#elif defined(ENGINE_REFLECTION_TERMS)
#ifdef MATERIAL_TOON
    // Toon 的环境项只有漫反射和边缘光。SSR 无需替换 Toon 表面的探针镜面项。
    SurfaceProbeSpecular = vec4(0.0);
    SurfaceReflectionResponse = vec4(0.0);
#else
    vec3 V = normalize(viewPos - fs_in.FragPos);
    vec3 f0 = getF0(base.rgb, mr.x);
    EnvironmentSpecular specular = evaluateEnvironmentSpecular(f0, mr.y, N, V);
    // 材质 AO 同时作用于已有探针照明和替换它的屏幕镜面光。
    // 单条 SSR 光线只替换底层探针，保留清漆用自身法线与粗糙度计算的环境反射。
    float scale = getAmbientOcclusion() * (hasIBL ? iblIntensity : 1.0) * (1.0 - coatWeight(V));
    SurfaceProbeSpecular = vec4(specular.probe * scale, 0.0);
    SurfaceReflectionResponse = vec4(specular.response * scale, 0.0);
#endif
#elif defined(ENGINE_FORWARD)
    if (alphaMode != 2) alpha = 1.0;
    // 不透明和裁剪表面只贡献发光 RGB。混合表面即使完全不透光，也没有自己的刚体速度。
    float transparentCoverage = alphaMode == 2 ? clamp(alpha, 0.0, 1.0) : 0.0;
    if (visualizeDirectionalCascades) {
        SceneColor = vec4(directionalCascadeColor(), alpha);
        BloomColor = vec4(0.0, 0.0, 0.0, transparentCoverage);
        return;
    }
    vec3 albedo = base.rgb;
    vec3 V = normalize(viewPos - fs_in.FragPos);
#ifdef MATERIAL_OUTDOOR_SKY
    SceneColor = vec4(outdoorSky(-V), 1.0);
    BloomColor = vec4(0.0);
    return;
#endif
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
}
