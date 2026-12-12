#if defined(ENGINE_SKIN_JOINTS) || defined(ENGINE_MORPH)

#ifdef ENGINE_SKIN_JOINTS
layout(location = 6) in uvec4 meshJoints;
layout(location = 7) in vec4 meshWeights;
layout(std140, binding = 3) uniform Skin {
    mat4 skinJoints[ENGINE_SKIN_JOINTS];
#ifdef ENGINE_RIGID_VELOCITY
    mat4 previousSkinJoints[ENGINE_SKIN_JOINTS];
#endif
};
#endif

#ifdef ENGINE_MORPH
layout(location = 8) in vec3 morphPosition;
#ifdef ENGINE_RIGID_VELOCITY
layout(location = 11) in vec3 previousMorphPosition;
#endif
#ifndef ENGINE_DEFORMATION_POSITION_ONLY
layout(location = 9) in vec3 morphNormal;
layout(location = 10) in vec3 morphTangent;
#endif
#endif

mat4 meshSkinMatrix(bool previous) {
#ifdef ENGINE_SKIN_JOINTS
    mat4 skin = mat4(0.0);
    float weightSum = 0.0;
    for (int i = 0; i < 4; ++i) {
        if (meshWeights[i] > 0.0) {
#ifdef ENGINE_RIGID_VELOCITY
            mat4 joint = previous ? previousSkinJoints[meshJoints[i]] : skinJoints[meshJoints[i]];
#else
            mat4 joint = skinJoints[meshJoints[i]];
#endif
            skin += meshWeights[i] * joint;
            weightSum += meshWeights[i];
        }
    }
    if (weightSum > 0.0) return skin / weightSum;
#endif
    return mat4(1.0);
}

vec4 deformMeshPosition(vec3 position, mat4 skin) {
#ifdef ENGINE_MORPH
    position += morphPosition;
#endif
    return skin * vec4(position, 1.0);
}

#ifdef ENGINE_RIGID_VELOCITY
vec4 deformPreviousMeshPosition(vec3 position) {
#ifdef ENGINE_MORPH
    position += previousMorphPosition;
#endif
    return meshSkinMatrix(true) * vec4(position, 1.0);
}
#endif

#ifndef ENGINE_DEFORMATION_POSITION_ONLY
float maxAbsComponent(vec3 value) {
    vec3 absoluteValue = abs(value);
    return max(max(absoluteValue.x, absoluteValue.y), absoluteValue.z);
}

vec3 unitOr(vec3 vector, vec3 fallback) {
    float scale = maxAbsComponent(vector);
    if (!(scale > 0.0) || isinf(scale)) return fallback;
    vec3 scaled = vector / scale;
    float lengthSq = dot(scaled, scaled);
    return lengthSq > 0.0 ? scaled * inversesqrt(lengthSq) : fallback;
}

void deformMeshBasis(inout vec3 normal, inout vec3 tangent, inout vec3 bitangent, mat3 skin) {
    vec3 baseNormal = unitOr(normal, vec3(0.0, 0.0, 1.0));
    float handedness = dot(cross(normal, tangent), bitangent) < 0.0 ? -1.0 : 1.0;
#ifdef ENGINE_MORPH
    normal += morphNormal;
    tangent += morphTangent;
#endif
    normal = unitOr(normal, baseNormal);
    // 基底只需要方向。先去掉共同尺度，使叉积和行列式避免随矩阵缩放而下溢或溢出。
    float scale = max(maxAbsComponent(skin[0]), max(maxAbsComponent(skin[1]), maxAbsComponent(skin[2])));
    mat3 linear = scale > 0.0 && !isinf(scale) ? skin / scale : mat3(0.0);
    bitangent = linear * (cross(normal, tangent) * handedness);
    tangent = linear * tangent;
    mat3 cofactors = mat3(cross(linear[1], linear[2]), cross(linear[2], linear[0]), cross(linear[0], linear[1]));
    float determinant = dot(linear[0], cofactors[0]);
    float relativeScale = length(linear[0]) * length(linear[1]) * length(linear[2]);
    if (abs(determinant) > 1e-6 * relativeScale)
        normal = unitOr(sign(determinant) * (cofactors * normal), normal);
}
#endif
#endif
