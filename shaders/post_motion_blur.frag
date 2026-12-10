#version 330 core
layout (location = 0) out vec4 FragColor;

in vec2 TexCoords;

uniform sampler2D sceneTexture;
uniform sampler2D lastTexture;

void main() {
    // 在线性 HDR 空间中累加，后续显示阶段再做色调映射。
    vec3 currentColor = texture(sceneTexture, TexCoords).rgb;
    vec3 historyColor = texture(lastTexture, TexCoords).rgb;
    FragColor = vec4(mix(currentColor, historyColor, 0.9), 1.0);
}
