#version 420 core

layout(location = 0) out vec4 sceneColor;
uniform sampler2D opaqueColor;
uniform sampler2D trace;
uniform sampler2D probeSpecular;
uniform sampler2D reflectionResponse;

void main() {
    ivec2 pixel = ivec2(gl_FragCoord.xy);
    sceneColor = texelFetch(opaqueColor, pixel, 0);
    vec4 hit = texelFetch(trace, pixel, 0);
    if (hit.a <= 0.0) return;

    vec3 probe = texelFetch(probeSpecular, pixel, 0).rgb;
    vec3 reflected = hit.rgb * texelFetch(reflectionResponse, pixel, 0).rgb;
    // 只替换探针镜面份额，保留不透明图中的直射、环境漫反射、自发光和 alpha。
    sceneColor.rgb += hit.a * (reflected - probe);
}
