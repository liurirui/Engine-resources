#version 330 core
in vec2 TexCoords;
uniform sampler2D diffuseMap;
uniform bool hasDiffuseMap;
uniform float opacity;
uniform int alphaMode;
uniform float alphaCutoff;
void main() {
    float alpha = opacity * (hasDiffuseMap ? texture(diffuseMap, TexCoords).a : 1.0);
    if (alphaMode == 1 && alpha < alphaCutoff) discard;
}
