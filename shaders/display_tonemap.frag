#version 330 core
out vec4 FragColor;
in vec2 TexCoords;
uniform sampler2D screenTexture;
#include "display_tonemap_curve.glsl"

void main() {
    vec3 hdrColor = max(texture(screenTexture, TexCoords).rgb, vec3(0.0));
    FragColor = toneMapDisplay(hdrColor);
}
