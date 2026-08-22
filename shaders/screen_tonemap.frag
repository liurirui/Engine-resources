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
    vec3 gammaCorrectedColor = pow(mappedColor, vec3(1.0 / 2.2));

    FragColor = vec4(gammaCorrectedColor, 1.0);
} 
