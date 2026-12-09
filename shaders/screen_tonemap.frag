#version 330 core
out vec4 FragColor;

in vec2 TexCoords;

uniform sampler2D screenTexture;
uniform float exposure;

void main()
{
    vec3 hdrColor = texture(screenTexture, TexCoords).rgb;
    // The scene framebuffer is HDR/linear. Map it before converting to the
    // display's sRGB response so bright light values do not clip.
    vec3 mappedColor = vec3(1.0) - exp(-hdrColor * max(exposure, 0.001));
#ifdef SCREEN_FRAMEBUFFER_SRGB
    FragColor = vec4(mappedColor, 1.0);
#else
    FragColor = vec4(pow(mappedColor, vec3(1.0 / 2.2)), 1.0);
#endif
} 
