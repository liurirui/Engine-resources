#version 330 core
in vec2 TexCoords;
out vec4 sceneColor;
uniform sampler2D resolved;
uniform sampler2D scene;
uniform vec2 jitterUV;

void main()
{
    ivec2 size = textureSize(resolved, 0);
    ivec2 pixel = clamp(ivec2(TexCoords * vec2(size)), ivec2(0), size - 1);
    sceneColor = vec4(texelFetch(resolved, pixel, 0).rgb, texture(scene, TexCoords + jitterUV).a);
}
