#version 330 core
out vec4 FragColor;

in vec2 TexCoords;
uniform sampler2D screenTexture;

void main()
{
    vec3 color = texture(screenTexture, TexCoords).rgb;
#ifdef SCREEN_FRAMEBUFFER_SRGB
    FragColor = vec4(color, 1.0);
#else
    FragColor = vec4(pow(max(color, vec3(0.0)), vec3(1.0 / 2.2)), 1.0);
#endif
}
