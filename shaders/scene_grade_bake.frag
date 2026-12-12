#version 420 core
#include "scene_grade_shaper.glsl"

uniform vec3 whiteBalance;
uniform float contrast;
uniform vec3 shadowStops;
uniform vec3 midtoneStops;
uniform vec3 highlightStops;
uniform int latticeSize;
layout(location = 0) out vec4 gradeKnot;

void main() {
    ivec2 texel = ivec2(gl_FragCoord.xy);
    ivec3 knot = ivec3(texel.x % latticeSize, texel.y, texel.x / latticeSize);
    vec3 rgb = gradeDecode(vec3(knot) / float(latticeSize - 1));
    rgb *= whiteBalance;

    // 对比轴的支点为场景线性中灰。轮组依据经过白平衡和对比后的亮度加权。
    const float gray = .18;
    rgb = gray * pow(rgb / gray, vec3(contrast));
    float luminance = dot(rgb, vec3(.2126, .7152, .0722));
    float shadows = 1.0 - smoothstep(.01, gray, luminance);
    float highlights = smoothstep(gray, 1.0, luminance);
    vec3 stops = shadows * shadowStops + (1.0 - shadows - highlights) * midtoneStops + highlights * highlightStops;
    gradeKnot = vec4(gradeEncode(rgb * exp2(stops)), 1.0);
}
