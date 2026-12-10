#version 330 core
in vec2 TexCoords;
out vec4 clippedHistory;
uniform sampler2D validatedHistory;
uniform sampler2D currentHistory;

vec3 toYCoCg(vec3 rgb)
{
    return vec3(dot(rgb, vec3(0.25, 0.5, 0.25)), 0.5 * (rgb.r - rgb.b), 0.5 * rgb.g - 0.25 * (rgb.r + rgb.b));
}

void main()
{
    ivec2 size = textureSize(currentHistory, 0);
    ivec2 pixel = clamp(ivec2(floor(TexCoords * vec2(size))), ivec2(0), size - 1);
    vec4 history = texelFetch(validatedHistory, pixel, 0);
    clippedHistory = vec4(0.0);
    if (history.a <= 0.0) return;
    vec3 centerRGB = texelFetch(currentHistory, pixel, 0).rgb;
    vec3 center = toYCoCg(centerRGB);
    vec3 low = center;
    vec3 high = low;
    for (int y = -1; y <= 1; ++y) {
        for (int x = -1; x <= 1; ++x) {
            ivec2 neighbor = clamp(pixel + ivec2(x, y), ivec2(0), size - 1);
            vec3 sampleColor = toYCoCg(texelFetch(currentHistory, neighbor, 0).rgb);
            low = min(low, sampleColor);
            high = max(high, sampleColor);
        }
    }
    // 从当前像素沿历史方向走到盒边，三个分量共用同一比例，避免分别截断产生新的色调。
    vec3 previous = toYCoCg(history.rgb);
    if (all(greaterThanEqual(previous, low)) && all(lessThanEqual(previous, high))) {
        clippedHistory = history;
        return;
    }
    vec3 direction = previous - center;
    float fraction = 1.0;
    for (int axis = 0; axis < 3; ++axis) {
        if (direction[axis] > 0.0) fraction = min(fraction, (high[axis] - center[axis]) / direction[axis]);
        if (direction[axis] < 0.0) fraction = min(fraction, (low[axis] - center[axis]) / direction[axis]);
    }
    clippedHistory = vec4(mix(centerRGB, history.rgb, fraction), history.a);
}
