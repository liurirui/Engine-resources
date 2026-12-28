#version 330 core
in vec2 TexCoords;
layout(location = 0) out vec4 sceneColor;
layout(location = 1) out vec4 sceneEmission;
uniform sampler2D background;
uniform sampler2D emission;
uniform vec2 colorOffset;
uniform vec2 rasterOffset;
uniform bool copyEmission;

void main() {
    sceneColor = texture(background, TexCoords + colorOffset);
    if (copyEmission) sceneEmission = texture(emission, TexCoords + rasterOffset);
}
