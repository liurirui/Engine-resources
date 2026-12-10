#version 330 core
layout (location = 0) out vec4 FragColor;
in vec2 TexCoords;
uniform sampler2D u_texture;
uniform vec2 textureSize;
uniform vec2 sourceOffsetUV;
void main()
{
    vec3 result = vec3(0.0);
    vec2 center = TexCoords + sourceOffsetUV;
    result += texture(u_texture, center + vec2(textureSize.x, 0.0)).rgb;
    result += texture(u_texture, center + vec2(-textureSize.x, 0.0)).rgb;
    result += texture(u_texture, center + vec2(0.0, textureSize.y)).rgb;
    result += texture(u_texture, center + vec2(0.0, -textureSize.y)).rgb;
    result /= 4.0;
    
    FragColor = vec4(result, 1.0);
}
