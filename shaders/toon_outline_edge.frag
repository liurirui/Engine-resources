#version 420 core

layout(location = 0) out vec4 OutlineSeed;

uniform sampler2D sceneDepth;
uniform sampler2D outlineNormalWidth;
uniform sampler2D outlineColor;
uniform vec2 projectionDepth;

float viewDepth(float depth) {
    return projectionDepth.y / (2.0 * depth - 1.0 + projectionDepth.x);
}

bool sameDeviceDepth(float captured, float actual) {
    // 场景深度为 D24。这里比较量化后的值，保留来自实际颜色绘制的表面身份。
    const float maxD24 = 16777215.0;
    return roundEven(captured * maxD24) == roundEven(actual * maxD24);
}

void main() {
    ivec2 pixel = ivec2(gl_FragCoord.xy);
    vec4 outline = texelFetch(outlineNormalWidth, pixel, 0);
    OutlineSeed = vec4(0.0);
    if (outline.a <= 0.0) return;
    float center = texelFetch(sceneDepth, pixel, 0).r;
    vec4 colorDepth = texelFetch(outlineColor, pixel, 0);
    if (!sameDeviceDepth(colorDepth.a, center)) return;
    ivec2 dimensions = textureSize(sceneDepth, 0);
    float centerDepth = viewDepth(center);
    const ivec2 offsets[] = ivec2[](ivec2(-1, 0), ivec2(1, 0), ivec2(0, -1), ivec2(0, 1));
    for (int i = 0; i < offsets.length(); ++i) {
        ivec2 neighbor = pixel + offsets[i];
        if (any(lessThan(neighbor, ivec2(0))) || any(greaterThanEqual(neighbor, dimensions))) continue;
        float sampleDevice = texelFetch(sceneDepth, neighbor, 0).r;
        float sampleDepth = viewDepth(sampleDevice);
        vec4 sampleOutline = texelFetch(outlineNormalWidth, neighbor, 0);
        bool visibleNeighbor = sampleOutline.a > 0.0 &&
            sameDeviceDepth(texelFetch(outlineColor, neighbor, 0).a, sampleDevice);
        // 只让较近的一边给深度断层播种。同一深度的拐角由有向视空间法线识别。
        bool depthEdge = sampleDepth - centerDepth > .015 * centerDepth;
        bool normalEdge = abs(sampleDepth - centerDepth) <= .015 * centerDepth &&
            visibleNeighbor && dot(outline.xyz, sampleOutline.xyz) < .82;
        if (depthEdge || normalEdge) {
            OutlineSeed = vec4(colorDepth.rgb, outline.a);
            return;
        }
    }
}
