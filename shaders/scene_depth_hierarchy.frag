#version 420 core

layout(location = 0) out vec4 depthBounds;
uniform sampler2D sceneDepth;
uniform mat4 inverseProjection;
#ifdef ENGINE_TRANSMISSION_BACKGROUND
uniform sampler2D sceneColor;
#endif

void main() {
    ivec2 pixel = ivec2(gl_FragCoord.xy);
    float depth = texelFetch(sceneDepth, pixel, 0).r;
    depthBounds = vec4(0.0);
#ifdef ENGINE_TRANSMISSION_BACKGROUND
    // 不透明 HDR 与对应的正向视深共用屏幕网格，背景的视深为零。
    depthBounds.rgb = texelFetch(sceneColor, pixel, 0).rgb;
#endif
    if (depth >= 1.0) return;
    vec2 uv = (vec2(pixel) + .5) / vec2(textureSize(sceneDepth, 0));
    vec4 position = inverseProjection * vec4(uv * 2.0 - 1.0, depth * 2.0 - 1.0, 1.0);
    float distance = -position.z / position.w;
    if (!(distance > 0.0) || isinf(distance)) return;
#ifdef ENGINE_TRANSMISSION_BACKGROUND
    depthBounds.a = distance;
#else
    // RG 分别存最近和最远的不透明表面视深。空背景用两个零表示。
    depthBounds.rg = vec2(distance);
#endif
}
