#version 330 core
layout (location = 0) out vec4 FragColor;

in vec2 TexCoords;

uniform sampler2D sceneTexture;
uniform vec2 center;
uniform float strength;

void main() {
    const int tapCount = 10;
    const float tapWeight = 0.1;
    vec2 direction = TexCoords - center;
    vec3 color = texture(sceneTexture, TexCoords).rgb;

    for (int tap = 1; tap <= tapCount; ++tap) {
        float distance = float(tap) / float(tapCount);
        vec2 offset = direction * distance * strength;
        color += texture(sceneTexture, TexCoords - offset).rgb * tapWeight;
    }

    FragColor = vec4(color / (1.0 + float(tapCount) * tapWeight), 1.0);
}
