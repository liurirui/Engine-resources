#version 420 core
#include "default_lit_blocks.glsl"
#include "mesh_deformation.glsl"
layout (location = 0) in vec3 aPos;
layout (location = 1) in vec3 aNormal;
layout (location = 2) in vec2 aTexCoords;
layout (location = 3) in vec3 aTangent;
layout (location = 4) in vec3 aBitangent;
layout (location = 5) in vec2 aTexCoords1;

out VS_OUT {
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
} vs_out;

#if defined(ENGINE_RIGID_INSTANCES) && !defined(ENGINE_SKIN_JOINTS) && !defined(ENGINE_MORPH)
uniform mat4 instanceModels[ENGINE_RIGID_INSTANCES];
#ifdef ENGINE_RIGID_VELOCITY
uniform mat4 instancePreviousClips[ENGINE_RIGID_INSTANCES];
#endif
#endif

void main() {
    // 逐项绘制和每批首项均读取原有参数，切换绘制方式不依赖上一批的数组内容。
    mat4 objectModel = model;
#ifdef ENGINE_RIGID_VELOCITY
    mat4 previousClip = previousClipFromLocal;
#endif
#if defined(ENGINE_RIGID_INSTANCES) && !defined(ENGINE_SKIN_JOINTS) && !defined(ENGINE_MORPH)
    if (gl_InstanceID > 0) {
        objectModel = instanceModels[gl_InstanceID];
#ifdef ENGINE_RIGID_VELOCITY
        previousClip = instancePreviousClips[gl_InstanceID];
#endif
    }
#endif
    vec4 localPosition = vec4(aPos, 1.0);
    vec3 localNormal = aNormal;
    vec3 localTangent = aTangent;
    vec3 localBitangent = aBitangent;
#if defined(ENGINE_SKIN_JOINTS) || defined(ENGINE_MORPH)
    mat4 skin = meshSkinMatrix(false);
    localPosition = deformMeshPosition(aPos, skin);
    deformMeshBasis(localNormal, localTangent, localBitangent, mat3(skin));
#endif
    vec4 worldPosition = objectModel * localPosition;
    mat3 normalMatrix = mat3(transpose(inverse(objectModel)));

    vec3 N = normalize(normalMatrix * localNormal);
    vec3 rawT = mat3(objectModel) * localTangent;
    vec3 rawB = mat3(objectModel) * localBitangent;
    vec3 T;
    vec3 B;

    vec3 orthogonalT = rawT - N * dot(N, rawT);
    if (length(orthogonalT) < 0.001 || length(rawB) < 0.001) {
        vec3 up = abs(N.y) < 0.999 ? vec3(0.0, 1.0, 0.0) : vec3(1.0, 0.0, 0.0);
        T = normalize(cross(up, N));
        B = normalize(cross(N, T));
    }
    else {
        // 非均匀缩放可能破坏导入切线与副切线的正交性。
        // 应用法线贴图前，重建正交归一的 TBN 基，并保留切线空间原有的手性。
        T = normalize(orthogonalT);
        float handedness = dot(cross(N, T), rawB) < 0.0 ? -1.0 : 1.0;
        B = normalize(cross(N, T)) * handedness;
    }

    vs_out.FragPos = worldPosition.xyz;
    vs_out.Normal = N;
    vs_out.TexCoords = aTexCoords;
    vs_out.TexCoords1 = aTexCoords1;
    vs_out.FragPosLightSpace = lightSpaceMatrix * worldPosition;
    vs_out.TBN = mat3(T, B, N);

    gl_Position = projection * view * worldPosition;
#ifdef ENGINE_RIGID_VELOCITY
    // 先插值同一表面点的两组齐次坐标，透视除法留给片元阶段。
    vs_out.currentStableClip = stableClipFromWorld * worldPosition;
    vec4 previousLocal = vec4(aPos, 1.0);
#if defined(ENGINE_SKIN_JOINTS) || defined(ENGINE_MORPH)
    if (hasPreviousPose) previousLocal = deformPreviousMeshPosition(aPos);
#endif
    vs_out.previousStableClip = previousClip * previousLocal;
#endif
}
