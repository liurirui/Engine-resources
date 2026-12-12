#version 330 core
out vec4 FragColor;
in vec2 TexCoords;
uniform sampler2D screenTexture;
#include "display_tonemap_curve.glsl"
#include "scene_grade_shaper.glsl"
uniform bool gradePreservesGray;
#ifdef ENGINE_GRADE_VOLUME
uniform sampler3D sceneGradeLut;

vec3 sampleGrade(vec3 shaped) {
    vec3 size = vec3(textureSize(sceneGradeLut, 0));
    return texture(sceneGradeLut, (shaped * (size - 1.0) + .5) / size).rgb;
}
#else
uniform sampler2D sceneGradeLut;

vec3 sampleGrade(vec3 shaped) {
    vec2 size = vec2(textureSize(sceneGradeLut, 0));
    float latticeSize = size.y;
    vec3 knot = shaped * (latticeSize - 1.0);
    float first = floor(knot.z);
    float second = min(first + 1.0, latticeSize - 1.0);
    // 像素中心坐标使每次双线性采样停在同一 B 层；最后显式插值相邻两层。
    vec2 center = knot.xy + .5;
    vec3 lower = texture(sceneGradeLut, (center + vec2(first * latticeSize, 0.0)) / size).rgb;
    vec3 upper = texture(sceneGradeLut, (center + vec2(second * latticeSize, 0.0)) / size).rgb;
    return mix(lower, upper, fract(knot.z));
}
#endif

void main() {
    vec3 hdrColor = max(texture(screenTexture, TexCoords).rgb, vec3(0.0));
    // 超出输入网格的值沿原 RGB 比例继续增亮，避免先于低曝光色调映射截断高光。
    float hdrScale = max(1.0, max(max(hdrColor.r, hdrColor.g), hdrColor.b) / gradeMaximum);
    vec3 graded = gradeDecode(sampleGrade(clamp(gradeEncode(hdrColor / hdrScale), 0.0, 1.0))) * hdrScale;
    // 纹理各轴插值的舍入略有差异。只有所有调色参数都保持灰轴时才消去该差异。
    if (gradePreservesGray && hdrColor.r == hdrColor.g && hdrColor.g == hdrColor.b)
        graded = vec3(dot(graded, vec3(.2126, .7152, .0722)));
    FragColor = toneMapDisplay(graded);
}
