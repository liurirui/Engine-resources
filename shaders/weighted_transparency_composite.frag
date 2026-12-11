#version 420 core

layout (location = 0) out vec4 sceneColor;
layout (location = 1) out vec4 bloomColor;
uniform sampler2D weightedColor;
uniform sampler2D weightedEmission;

void main() {
    ivec2 pixel = ivec2(gl_FragCoord.xy);
    vec4 accum = texelFetch(weightedColor, pixel, 0);
    if (!(accum.a > 0.0)) discard;
    vec4 emission = texelFetch(weightedEmission, pixel, 0);
    float coverage = 1.0 - exp(-emission.a);
    sceneColor = vec4(accum.rgb / accum.a, coverage);
    bloomColor = vec4(emission.rgb / accum.a, coverage);
}
