#version 330 core
out vec4 FragColor;
in vec2 TexCoords;

uniform sampler2D screenTexture;
uniform float gradeGain;
uniform vec3 gradeBias;
#ifdef VIEWER_GRADE_DEPTH
uniform sampler2D effectSceneDepth;
#endif
#ifdef VIEWER_GRADE_EXTENTS
uniform vec2 effectSourceExtent;
uniform vec2 effectDestinationExtent;
#endif

void main() {
    // 输入和输出均为线性 RGB。保留 HDR 高亮，让色调映射统一处理白点。
    vec4 sampled = texture(screenTexture, TexCoords);
    vec3 graded = sampled.rgb * gradeGain + gradeBias;
#ifdef VIEWER_GRADE_DEPTH
    graded *= texture(effectSceneDepth, TexCoords).r;
#endif
#ifdef VIEWER_GRADE_EXTENTS
    graded *= min(effectSourceExtent.x / effectDestinationExtent.x, effectSourceExtent.y / effectDestinationExtent.y);
#endif
    FragColor = vec4(graded, sampled.a);
}
