#version 330 core
in vec2 TexCoords;
layout(location=0) out vec4 resolvedHistory;
layout(location=1) out vec4 feedback;
uniform sampler2D currentHistory;
#ifdef ENGINE_USE_HISTORY
uniform sampler2D clippedHistory;
uniform sampler2D velocity;
uniform sampler2D previousFeedback;
uniform vec2 jitterUV;
#ifdef ENGINE_REACTIVE_HISTORY
uniform sampler2D unfilteredHistory;
uniform sampler2D currentCoverage;
uniform sampler2D previousCoverage;
uniform bool useCurrentCoverage;
uniform bool usePreviousCoverage;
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

const vec3 luma = vec3(0.2126, 0.7152, 0.0722);

#if defined(ENGINE_USE_HISTORY) && defined(ENGINE_REACTIVE_HISTORY)
// 当两帧的同层邻域仍有共同颜色时，局部反差可能来自抖动对细边的交替采样。
bool supportsCoverage(ivec2 pixel, ivec2 size, vec4 current, vec4 prior)
{
    vec3 delta = current.rgb - prior.rgb;
    // 至少一处邻点的跨帧色差不超过中心的一半，用平方距离比较，排除整片亮度突变。
    float threshold = 0.25 * dot(delta, delta);
    float tolerance = 0.01 + 0.01 * current.a;
    bool hasStableNeighbor = false;
    for (int y = -1; y <= 1; ++y) {
        for (int x = -1; x <= 1; ++x) {
            ivec2 p = clamp(pixel + ivec2(x, y), ivec2(0), size - 1);
            vec4 a = texelFetch(currentHistory, p, 0);
            vec4 b = texelFetch(unfilteredHistory, p, 0);
            // 遮挡边缘即使只有一个邻点跨层，也沿用原裁剪，防止把前景颜色拖到背景。
            if (a.a <= 0.0 || b.a <= 0.0 || abs(a.a - current.a) > tolerance || abs(b.a - prior.a) > tolerance) return false;
            // 在同一输出位置比较未混合的亮度。任一邻点超出近期波幅，就保留对局部突变的响应。
            vec4 previous = texelFetch(previousFeedback, p, 0);
            float luminance = dot(a.rgb, luma);
            if (abs(luminance - previous.b) > 1.5 * previous.a + 0.01) return false;
            vec3 difference = a.rgb - b.rgb;
            if (dot(difference, difference) <= threshold) hasStableNeighbor = true;
        }
    }
    return hasStableNeighbor;
}
#endif

void main()
{
    ivec2 size = textureSize(currentHistory, 0);
    ivec2 pixel = clamp(ivec2(floor(TexCoords * vec2(size))), ivec2(0), size - 1);
    vec4 current = texelFetch(currentHistory, pixel, 0);
    resolvedHistory = current;
    float currentY = dot(current.rgb, luma);
    float sampleY = clamp(currentY, 0.0, 65504.0);
    feedback = vec4(0.0, 1.0, sampleY, 0.0);
#ifdef ENGINE_USE_HISTORY
    vec4 history = texelFetch(clippedHistory, pixel, 0);
    if (history.a <= 0.0) return;
    ivec2 sceneSize = textureSize(velocity, 0);
    ivec2 rasterPixel = clamp(ivec2(floor((TexCoords + jitterUV) * vec2(sceneSize))), ivec2(0), sceneSize - 1);
    vec2 motion = texelFetch(velocity, rasterPixel, 0).rg;
    ivec2 priorPixel = clamp(ivec2(floor((TexCoords - motion) * vec2(size))), ivec2(0), size - 1);
    vec4 state = texelFetch(previousFeedback, priorPixel, 0);
    float samples = min(state.g, 7.0);
    float historyY = dot(history.rgb, luma);
    float relativeChange = abs(currentY - historyY) / max(0.01, max(abs(currentY), abs(historyY)));
#ifdef ENGINE_REACTIVE_HISTORY
    // 颜色裁剪可能已将旧高亮截到当前值。用裁剪前的历史也度量亮度突变。
    vec4 prior = texelFetch(unfilteredHistory, pixel, 0);
    float unfilteredY = dot(prior.rgb, luma);
    relativeChange = max(relativeChange, abs(currentY - unfilteredY) / max(0.01, max(abs(currentY), abs(unfilteredY))));
#endif
    // 八样本窗口给静止表面最高 7/8 的反馈；运动以渲染像素计，亮度突变也降低历史所占比例。
    float weight = (samples / (samples + 1.0)) / (1.0 + length(motion * vec2(sceneSize)) / 8.0 + relativeChange);
#ifdef ENGINE_REACTIVE_HISTORY
    // 两张遮罩都在稳定历史网格上。当前像素精确取值，旧位置跟随背景运动并覆盖历史插值足迹。
    bool covered = useCurrentCoverage ? texelFetch(currentCoverage, pixel, 0).r > 0.0 :
        insideBounds(TexCoords, reactiveMin, reactiveMax);
    vec2 previousUV = TexCoords - motion;
    bool wasCovered = usePreviousCoverage ? textureLod(previousCoverage, previousUV, 0.0).r > 0.0 :
        insideBounds(previousUV, previousReactiveMin, previousReactiveMax);
    bool transparent = covered || wasCovered;
    if (transparent) weight = min(weight, 0.125);
    else if (length(motion * vec2(sceneSize)) < 0.001) {
        float change = abs(sampleY - state.b);
        // 单次变化最多提升其幅度的 5/8，乘判定系数 1.5 后仍不足以放行同幅度的反向突变。
        // 重复变化可逐步达到完整波幅，旧峰每帧衰减 1/16，避免长期沿用过期的波动范围。
        float observed = min(change, state.a + 0.625 * change);
        feedback.a = max(observed, state.a * 0.9375);
        if (relativeChange > 0.001 && supportsCoverage(pixel, size, current, prior)) {
            // 细线漏采时当前颜色盒会收缩。仅对此类静止覆盖使用已通过深度验证的裁剪前颜色。
            history = prior;
            weight = samples / (samples + 1.0);
        }
    }
#endif
    resolvedHistory.rgb = mix(current.rgb, history.rgb, weight);
    feedback.rg = vec2(weight, samples + 1.0);
#endif
}
