#version 330 core
out vec4 FragColor;

in vec2 TexCoords;
uniform sampler2D screenTexture;
uniform vec3 outputQuantizationLevels;
uniform int ditherSeed;

#ifdef ENGINE_GRAPH_PREVIEW
uniform int previewMode;

// 诊断图先映射到线性显示范围，再沿用屏幕的单次 sRGB 编码。速度单位为稳定 UV/帧。
vec3 previewColor(vec4 value) {
    if (previewMode == 1) return vec3(pow(max(1.0 - value.r, 0.0), 0.25));
    if (previewMode == 2) return value.a > 0.5 ? vec3(value.rg, 0.0) : vec3(0.0);
    if (previewMode == 3) return value.a > 0.5 ? vec3(value.b) : vec3(0.0);
    if (previewMode == 4) return vec3(value.rg * 10.0 + 0.5, 0.5);
    if (previewMode == 5) return vec3(value.r);
    if (previewMode == 6) return max(value.rgb, vec3(0.0)) / (1.0 + max(value.rgb, vec3(0.0)));
    return value.rgb;
}
#endif

vec3 encodeSrgb(vec3 linear) {
    vec3 color = clamp(linear, 0.0, 1.0);
    vec3 powerSegment = 1.055 * pow(color, vec3(1.0 / 2.4)) - .055;
    return mix(powerSegment, 12.92 * color, lessThanEqual(color, vec3(.0031308)));
}

vec3 decodeSrgb(vec3 encoded) {
    vec3 powerSegment = pow((encoded + .055) / 1.055, vec3(2.4));
    return mix(powerSegment, encoded / 12.92, lessThanEqual(encoded, vec3(.04045)));
}

float displayNoise(uvec2 pixel) {
    uint hash = (pixel.x * 1973u + pixel.y * 9277u) ^ (uint(ditherSeed) * 26699u + 911u);
    hash = (hash ^ (hash >> 16u)) * 0x7feb352du;
    hash = (hash ^ (hash >> 15u)) * 0x846ca68bu;
    hash ^= hash >> 16u;
    return float(hash & 0x00ffffffu) / 16777216.0 - .5;
}

vec3 ditherEncoded(vec3 encoded) {
    bvec3 quantized = greaterThan(outputQuantizationLevels, vec3(0.0));
    vec3 levels = max(outputQuantizationLevels, vec3(1.0));
    float threshold = .5 + displayNoise(uvec2(gl_FragCoord.xy));
    // 写入可表示的码值，避免窗口或附件自行选用截断阈值。
    vec3 codes = floor(encoded * levels + threshold);
    return mix(encoded, clamp(codes / levels, 0.0, 1.0), quantized);
}

void main() {
#ifdef ENGINE_GRAPH_PREVIEW
    vec3 color = previewColor(texture(screenTexture, TexCoords));
#else
    vec3 color = texture(screenTexture, TexCoords).rgb;
#endif
#ifdef SCREEN_FRAMEBUFFER_SRGB
    if (any(greaterThan(outputQuantizationLevels, vec3(0.0)))) {
        // 扰动在编码域按通道计算。写回线性值，由实际 sRGB 附件进行最终编码。
        color = decodeSrgb(ditherEncoded(encodeSrgb(color)));
    }
#else
    color = encodeSrgb(color);
    if (any(greaterThan(outputQuantizationLevels, vec3(0.0)))) color = ditherEncoded(color);
#endif
    FragColor = vec4(color, 1.0);
}
