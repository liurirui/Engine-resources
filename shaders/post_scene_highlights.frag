#version 330 core
layout (location = 0) out vec4 FragColor;
in vec2 TexCoords;
uniform sampler2D u_texture;
uniform vec2 thresholdKnee;

vec3 highlights(vec3 source) {
    vec3 color = max(source, vec3(0.0));
    float luminance = dot(color, vec3(0.2126, 0.7152, 0.0722));
    if (luminance <= 0.0) return vec3(0.0);
    float excess = luminance - thresholdKnee.x;
    float contribution = max(excess, 0.0);
    if (thresholdKnee.y > 0.0) {
        float t = clamp(excess / thresholdKnee.y + 1.0, 0.0, 2.0);
        contribution = max(contribution, (0.25 * thresholdKnee.y) * t * t);
    }
    return color * (contribution / luminance);
}

#ifdef ENGINE_SSAA_BLOOM
uniform vec2 firstLevelExtent;
uniform int extractHighlights;

void main() {
    // 源边界乘以首层尺寸，目标边界乘以源尺寸，两者落在同一整数坐标系。
    // 半分辨率尺寸可能向下取整，逐轴求交可把边界纹素按面积分给相邻输出。
    ivec2 grid = ivec2(firstLevelExtent);
    ivec2 size = textureSize(u_texture, 0);
    ivec2 lo = ivec2(gl_FragCoord.xy) * size;
    ivec2 hi = lo + size;
    ivec2 begin = lo / grid;
    ivec2 end = (hi + grid - 1) / grid;
    vec3 sum = vec3(0.0);
    float total = 0.0;
    for (int y = begin.y; y < end.y; ++y) {
        for (int x = begin.x; x < end.x; ++x) {
            ivec2 p = ivec2(x, y);
            vec2 overlap = vec2(min(hi, (p + 1) * grid) - max(lo, p * grid));
            float area = overlap.x * overlap.y;
            vec3 source = texelFetch(u_texture, p, 0).rgb;
            // 发光遮罩直接汇聚。场景高亮先逐源提取，避免细线被暗背景平均到阈值以下。
            sum += area * (extractHighlights != 0 ? highlights(source) : source);
            total += area;
        }
    }
    FragColor = vec4(sum / total, 1.0);
}
#else
vec3 highlightsAt(vec2 uv) {
    return highlights(texture(u_texture, uv).rgb);
}

void main() {
    vec2 halfTexel = 0.5 / vec2(textureSize(u_texture, 0));
    vec3 filtered = 0.25 * highlightsAt(TexCoords - halfTexel)
                  + 0.25 * highlightsAt(TexCoords + vec2(halfTexel.x, -halfTexel.y))
                  + 0.25 * highlightsAt(TexCoords + vec2(-halfTexel.x, halfTexel.y))
                  + 0.25 * highlightsAt(TexCoords + halfTexel);
    FragColor = vec4(filtered, 1.0);
}
#endif
