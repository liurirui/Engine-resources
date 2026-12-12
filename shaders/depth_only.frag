#version 330 core
#include "material_uv.glsl"
in vec2 TexCoords;
in vec2 TexCoords1;
uniform vec3 baseColorScaleSet;
uniform vec3 baseColorOffsetRotation;
uniform sampler2D diffuseMap;
uniform bool hasDiffuseMap;
uniform float opacity;
uniform int alphaMode;
uniform float alphaCutoff;
void main() {
    vec2 uv = materialUV(TexCoords, TexCoords1, baseColorScaleSet, baseColorOffsetRotation);
    float alpha = opacity * (hasDiffuseMap ? texture(diffuseMap, uv).a : 1.0);
    if (alphaMode == 1 && alpha < alphaCutoff) discard;
}
