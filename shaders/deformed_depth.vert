#version 420 core
#define ENGINE_DEFORMATION_POSITION_ONLY
#include "mesh_deformation.glsl"
layout(location = 0) in vec3 aPos;
layout(location = 2) in vec2 aTexCoords;
layout(location = 5) in vec2 aTexCoords1;

out vec2 TexCoords;
out vec2 TexCoords1;
uniform mat4 lightSpaceMatrix;
uniform mat4 model;

void main() {
    TexCoords = aTexCoords;
    TexCoords1 = aTexCoords1;
    gl_Position = lightSpaceMatrix * model * deformMeshPosition(aPos, meshSkinMatrix(false));
}
