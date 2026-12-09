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
    color = clamp(color, 0.0, 1.0);
    vec3 linearSegment = 12.92 * color;
    vec3 powerSegment = 1.055 * pow(color, vec3(1.0 / 2.4)) - 0.055;
    FragColor = vec4(mix(powerSegment, linearSegment, lessThanEqual(color, vec3(0.0031308))), 1.0);
#endif
}
