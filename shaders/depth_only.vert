#version 330 core
layout (location = 0) in vec3 aPos;

layout (location = 2) in vec2 aTexCoords;
layout (location = 5) in vec2 aTexCoords1;
out vec2 TexCoords;
out vec2 TexCoords1;
uniform mat4 lightSpaceMatrix;
uniform mat4 model;
#ifdef ENGINE_RIGID_INSTANCES
uniform mat4 instanceModels[ENGINE_RIGID_INSTANCES];
#endif

void main()
{
    TexCoords = aTexCoords;
    TexCoords1 = aTexCoords1;
    mat4 objectModel = model;
#ifdef ENGINE_RIGID_INSTANCES
    if (gl_InstanceID > 0) objectModel = instanceModels[gl_InstanceID];
#endif
    gl_Position = lightSpaceMatrix * objectModel * vec4(aPos, 1.0);
}
