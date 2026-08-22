#version 330 core
layout (location = 0) in vec3 aPos;
layout (location = 1) in vec3 aNormal;
layout (location = 2) in vec2 aTexCoords;
layout (location = 3) in vec3 aTangent;
layout (location = 4) in vec3 aBitangent;

out VS_OUT {
    vec3 FragPos;
    vec3 Normal;
    vec2 TexCoords;
    vec4 FragPosLightSpace;
    mat3 TBN;
} vs_out;

uniform mat4 model;
uniform mat4 view;
uniform mat4 projection;
uniform mat4 lightSpaceMatrix;

void main() {
    vec4 worldPosition = model * vec4(aPos, 1.0);
    mat3 normalMatrix = mat3(transpose(inverse(model)));

    vec3 N = normalize(normalMatrix * aNormal);
    vec3 rawT = normalMatrix * aTangent;
    vec3 rawB = normalMatrix * aBitangent;
    vec3 T;
    vec3 B;

    vec3 orthogonalT = rawT - N * dot(N, rawT);
    if (length(orthogonalT) < 0.001 || length(rawB) < 0.001) {
        vec3 up = abs(N.y) < 0.999 ? vec3(0.0, 1.0, 0.0) : vec3(1.0, 0.0, 0.0);
        T = normalize(cross(up, N));
        B = normalize(cross(N, T));
    }
    else {
        // Imported tangent/bitangent vectors are not guaranteed to remain
        // orthogonal after a non-uniform model transform.  Rebuild an
        // orthonormal, handed TBN basis before applying a normal map.
        T = normalize(orthogonalT);
        float handedness = dot(cross(N, T), rawB) < 0.0 ? -1.0 : 1.0;
        B = normalize(cross(N, T)) * handedness;
    }

    vs_out.FragPos = worldPosition.xyz;
    vs_out.Normal = N;
    vs_out.TexCoords = aTexCoords;
    vs_out.FragPosLightSpace = lightSpaceMatrix * worldPosition;
    vs_out.TBN = mat3(T, B, N);

    gl_Position = projection * view * worldPosition;
}
