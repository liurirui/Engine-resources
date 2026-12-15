#version 330 core

layout(location = 0) out vec4 color;
uniform sampler2D sceneTexture;
uniform vec2 displayExtent;
uniform int tent;

// 三角核的累积分布，横轴以一个显示像素为单位。边缘只统计落入图内的面积。
vec2 integral(vec2 x) {
    vec2 t = clamp(x, -1.0, 1.0);
    vec2 a = 1.0 - abs(t);
    return mix(.5 * a * a, 1.0 - .5 * a * a, greaterThanEqual(t, vec2(0.0)));
}

void main() {
    ivec2 dst = ivec2(gl_FragCoord.xy);
    ivec2 grid = ivec2(displayExtent);
    ivec2 size = textureSize(sceneTexture, 0);
    // Box 使用整数网格相交，避免非整数倍率下的浮点边界误差。
    ivec2 lo = dst * size;
    ivec2 hi = lo + size;
    ivec2 begin = lo / grid;
    ivec2 end = (hi + grid - 1) / grid;
    vec2 scale = vec2(size) / displayExtent;
    vec2 center = (vec2(dst) + .5) * scale;
    if (tent != 0) {
        begin = max(ivec2(0), ivec2(floor(center - scale)));
        end = min(size, ivec2(ceil(center + scale)));
    }
    vec4 sum = vec4(0.0);
    float total = 0.0;
    for (int y = begin.y; y < end.y; ++y) {
        for (int x = begin.x; x < end.x; ++x) {
            ivec2 p = ivec2(x, y);
            vec2 weight;
            if (tent != 0) {
                vec2 delta = vec2(p) - center;
                weight = integral((delta + 1.0) / scale) - integral(delta / scale);
            } else {
                weight = vec2(min(hi, (p + 1) * grid) - max(lo, p * grid));
            }
            float w = weight.x * weight.y;
            sum += texelFetch(sceneTexture, p, 0) * w;
            total += w;
        }
    }
    color = sum / total;
}
