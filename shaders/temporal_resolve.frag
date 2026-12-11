#version 330 core
in vec2 TexCoords;
layout(location=0) out vec4 resolvedHistory;
layout(location=1) out vec2 feedback;
uniform sampler2D currentHistory;
#ifdef ENGINE_USE_HISTORY
uniform sampler2D clippedHistory;
uniform sampler2D velocity;
uniform sampler2D previousFeedback;
uniform vec2 jitterUV;
#ifdef ENGINE_REACTIVE_HISTORY
uniform sampler2D unfilteredHistory;
uniform vec2 reactiveMin;
uniform vec2 reactiveMax;
uniform vec2 previousReactiveMin;
uniform vec2 previousReactiveMax;

bool insideBounds(vec2 uv, vec2 low, vec2 high)
{
    return all(greaterThanEqual(uv, low)) && all(lessThanEqual(uv, high));
}
#endif
#endif

void main()
{
    ivec2 size = textureSize(currentHistory, 0);
    ivec2 pixel = clamp(ivec2(floor(TexCoords * vec2(size))), ivec2(0), size - 1);
    vec4 current = texelFetch(currentHistory, pixel, 0);
    resolvedHistory = current;
    feedback = vec2(0.0, 1.0);
#ifdef ENGINE_USE_HISTORY
    vec4 history = texelFetch(clippedHistory, pixel, 0);
    if (history.a <= 0.0) return;
    ivec2 sceneSize = textureSize(velocity, 0);
    ivec2 rasterPixel = clamp(ivec2(floor((TexCoords + jitterUV) * vec2(sceneSize))), ivec2(0), sceneSize - 1);
    vec2 motion = texelFetch(velocity, rasterPixel, 0).rg;
    ivec2 priorPixel = clamp(ivec2(floor((TexCoords - motion) * vec2(size))), ivec2(0), size - 1);
    float samples = min(texelFetch(previousFeedback, priorPixel, 0).g, 7.0);
    vec3 luma = vec3(0.2126, 0.7152, 0.0722);
    float currentY = dot(current.rgb, luma);
    float historyY = dot(history.rgb, luma);
    float relativeChange = abs(currentY - historyY) / max(0.01, max(abs(currentY), abs(historyY)));
#ifdef ENGINE_REACTIVE_HISTORY
    // 颜色裁剪可能已将旧高亮截到当前值。用裁剪前的历史也度量亮度突变。
    float unfilteredY = dot(texelFetch(unfilteredHistory, pixel, 0).rgb, luma);
    relativeChange = max(relativeChange, abs(currentY - unfilteredY) / max(0.01, max(abs(currentY), abs(unfilteredY))));
#endif
    // 八样本窗口给静止表面最高 7/8 的反馈；运动以渲染像素计，亮度突变也降低历史所占比例。
    float weight = (samples / (samples + 1.0)) / (1.0 + length(motion * vec2(sceneSize)) / 8.0 + relativeChange);
#ifdef ENGINE_REACTIVE_HISTORY
    if (insideBounds(TexCoords, reactiveMin, reactiveMax) ||
        insideBounds(TexCoords - motion, previousReactiveMin, previousReactiveMax)) weight = min(weight, 0.125);
#endif
    resolvedHistory.rgb = mix(current.rgb, history.rgb, weight);
    feedback = vec2(weight, samples + 1.0);
#endif
}
