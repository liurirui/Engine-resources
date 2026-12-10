#version 330 core
in vec2 TexCoords;
out vec4 historyColorDepth;
uniform sampler2D sceneColor;
uniform sampler2D sceneDepth;
uniform vec2 jitterUV;
uniform mat4 inverseProjection;

void main()
{
    // 输出网格保持稳定；同一特征在当前光栅输入中位于稳定坐标加抖动。
    vec2 rasterUV = TexCoords + jitterUV;
    ivec2 size = textureSize(sceneDepth, 0);
    ivec2 pixel = clamp(ivec2(floor(rasterUV * vec2(size))), ivec2(0), size - 1);
    float depth = texelFetch(sceneDepth, pixel, 0).r;
    vec2 stableDepthUV = (vec2(pixel) + 0.5) / vec2(size) - jitterUV;
    vec4 viewPoint = inverseProjection * vec4(2.0 * stableDepthUV - 1.0, 2.0 * depth - 1.0, 1.0);
    float distanceZ = depth < 1.0 ? -viewPoint.z / viewPoint.w : 0.0;
    historyColorDepth = vec4(texture(sceneColor, rasterUV).rgb, distanceZ);
}
