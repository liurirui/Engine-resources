#version 330 core
out vec4 FragColor;

in vec2 TexCoords;

uniform sampler2D screenTexture;
uniform float exposure;

void main()
{
    vec3 hdrColor = max(texture(screenTexture, TexCoords).rgb, vec3(0.0));
    FragColor = vec4(vec3(1.0) - exp(-hdrColor * max(exposure, 0.001)), 1.0);
}
