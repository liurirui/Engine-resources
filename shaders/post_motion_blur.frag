#version 330 core
layout (location = 0) out vec4 FragColor;

in vec2 TexCoords;

uniform sampler2D sceneTexture;
uniform sampler2D lastTexture;

void main() {
    // Accumulate linear HDR. The display pass applies tone mapping afterward.
    vec3 currentColor = texture(sceneTexture, TexCoords).rgb;
    vec3 historyColor = texture(lastTexture, TexCoords).rgb;
    FragColor = vec4(mix(currentColor, historyColor, 0.9), 1.0);
}
