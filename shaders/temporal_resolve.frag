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

#ifdef ENGINE_REACTIVE_HISTORY
const float stationarySpeed = 0.001; // 每帧的光栅像素数

bool sameLayer(float a, float b)
{
    // 零深度表示清屏背景，只能和背景对应。
    if (a <= 0.0 || b <= 0.0) return a == b;
    return abs(a - b) <= 0.01 + 0.01 * a;
}

// 移动前景首次覆盖像素时没有匹配的历史。只在轮廓上沿运动主轴积分当前帧，
// 将两侧半像素内的颜色看作线性变化，中心与两邻点的面积权重为 3/4、1/8、1/8。
vec3 movingEdgeColor(ivec2 pixel, ivec2 size, vec4 current, vec2 velocityUV)
{
    vec2 pixels = abs(velocityUV * vec2(size));
    ivec2 axis = pixels.x >= pixels.y ? ivec2(1, 0) : ivec2(0, 1);
    vec4 left = texelFetch(currentHistory, max(pixel - axis, ivec2(0)), 0);
    vec4 right = texelFetch(currentHistory, min(pixel + axis, size - 1), 0);
    if (sameLayer(current.a, left.a) && sameLayer(current.a, right.a)) return current.rgb;
    return 0.75 * current.rgb + 0.125 * (left.rgb + right.rgb);
}
#endif

#if defined(ENGINE_STATIC_COVERAGE) || defined(ENGINE_MOVING_COVERAGE)
uniform sampler2D coverageHistory;
uniform sampler2D surfaceMotion;
uniform sampler2D surfaceValidity;
#endif

#ifdef ENGINE_MOVING_COVERAGE
// 轮廓像素的颜色包含两层覆盖率，而深度只记录当前采样到的一层。
// 跟随前景回查，要求前后两帧都存在同一条边，并限制两侧的相对滑动。
bool movingCoverage(ivec2 pixel, ivec2 size, ivec2 sceneSize, vec4 current,
                    vec4 front, vec2 previousUV, out vec3 color)
{
    ivec2 previousPixel = ivec2(floor(previousUV * vec2(size)));
    if (any(lessThan(previousPixel, ivec2(1))) || any(greaterThanEqual(previousPixel, size - 1))) return false;
    ivec2 farPixel = pixel;
    float farDepth = front.a;
    vec3 low = current.rgb;
    vec3 high = current.rgb;
    for (int y = -1; y <= 1; ++y) {
        for (int x = -1; x <= 1; ++x) {
            ivec2 p = clamp(pixel + ivec2(x, y), ivec2(0), size - 1);
            vec4 sampleNow = texelFetch(currentHistory, p, 0);
            if (sampleNow.a > farDepth) {
                farDepth = sampleNow.a;
                farPixel = p;
            }
            low = min(low, sampleNow.rgb);
            high = max(high, sampleNow.rgb);
        }
    }
    if (sameLayer(farDepth, front.a) ||
        (!sameLayer(current.a, front.a) && !sameLayer(current.a, farDepth))) return false;

    vec2 uv = (vec2(farPixel) + 0.5) / vec2(size) + jitterUV;
    ivec2 tap = clamp(ivec2(floor(uv * vec2(sceneSize))), ivec2(0), sceneSize - 1);
    vec4 valid = texelFetch(surfaceValidity, tap, 0);
    vec2 farMotion = texelFetch(surfaceMotion, tap, 0).rg;
    // 两层相对移动超过半个输出像素时，旧覆盖关系不再可靠。
    if (valid.r < 0.5 || length((front.rg - farMotion) * vec2(size)) > 0.5) return false;
    uvec3 bytes = uvec3(round(valid.gba * 255.0));
    float previousFar = uintBitsToFloat((bytes.x << 24u) | (bytes.y << 16u) | (bytes.z << 8u));
    if (previousFar <= front.b || sameLayer(previousFar, front.b)) return false;
    bool nearFound = false;
    bool farFound = false;
    for (int y = -1; y <= 1; ++y) {
        for (int x = -1; x <= 1; ++x) {
            float depth = texelFetch(coverageHistory, previousPixel + ivec2(x, y), 0).a;
            bool nearLayer = sameLayer(depth, front.b);
            bool farLayer = sameLayer(depth, previousFar);
            // 双线性足迹内不能混入第三个深度层或未写入的背景。
            if (!nearLayer && !farLayer) return false;
            nearFound = nearFound || nearLayer;
            farFound = farFound || farLayer;
        }
    }
    if (!nearFound || !farFound) return false;
    color = clamp(textureLod(coverageHistory, previousUV, 0.0).rgb, low, high);
    return true;
}
#endif

#ifdef ENGINE_STATIC_COVERAGE

bool stationarySurface(ivec2 p, ivec2 size, ivec2 sceneSize, float currentDepth)
{
    // TAAU 的输出像素与光栅纹素不等大，按捕获时的同一偏移找到实际采样点。
    vec2 uv = (vec2(p) + 0.5) / vec2(size) + jitterUV;
    ivec2 tap = clamp(ivec2(floor(uv * vec2(sceneSize))), ivec2(0), sceneSize - 1);
    vec4 valid = texelFetch(surfaceValidity, tap, 0);
    vec2 speed = texelFetch(surfaceMotion, tap, 0).rg * vec2(sceneSize);
    if (valid.r < 0.5 || length(speed) >= stationarySpeed) return false;
    // 沿视线运动的表面可能几乎没有屏幕位移，仍需核对它自己的前帧视深。
    uvec3 bytes = uvec3(round(valid.gba * 255.0));
    float expected = uintBitsToFloat((bytes.x << 24u) | (bytes.y << 16u) | (bytes.z << 8u));
    return sameLayer(currentDepth, expected);
}

// 同一个稳定像素可以被前后两层轮流覆盖。只累积颜色，绝不把混合深度留给下一帧。
bool stationaryCoverage(ivec2 pixel, ivec2 size, ivec2 sceneSize, vec4 current, float limit, out vec3 historyColor)
{
    vec4 prior = texelFetch(coverageHistory, pixel, 0);
    vec3 delta = current.rgb - prior.rgb;
    // 分层处前一帧可能刚好只覆盖半个像素。还要对照已累积的颜色，
    // 防止一块板移走时借用旁边同深度物体的历史。
    if (!sameLayer(current.a, prior.a) && abs(dot(delta, luma)) > limit) return false;
    float threshold = 0.25 * dot(delta, delta);
    bool stableNeighbor = false;
    bool consistentChange = true;
    bool singleLayer = current.a > 0.0 && sameLayer(current.a, prior.a);
    bool hasSurface = false;
    bool oldLayerPresent = false;
    bool newLayerPresent = false;
    vec3 low = current.rgb;
    vec3 high = current.rgb;
    for (int y = -1; y <= 1; ++y) {
        for (int x = -1; x <= 1; ++x) {
            ivec2 p = clamp(pixel + ivec2(x, y), ivec2(0), size - 1);
            vec4 sampleNow = texelFetch(currentHistory, p, 0);
            vec4 sampleThen = texelFetch(coverageHistory, p, 0);
            singleLayer = singleLayer && sameLayer(current.a, sampleNow.a) && sameLayer(prior.a, sampleThen.a);
            vec3 difference = sampleNow.rgb - sampleThen.rgb;
            stableNeighbor = stableNeighbor || dot(difference, difference) <= threshold;
            vec4 previous = texelFetch(previousFeedback, p, 0);
            float change = abs(dot(sampleNow.rgb, luma) - previous.b);
            consistentChange = consistentChange && change <= 1.5 * previous.a + 0.01;
            oldLayerPresent = oldLayerPresent || sameLayer(prior.a, sampleNow.a);
            newLayerPresent = newLayerPresent || sameLayer(current.a, sampleThen.a);
            low = min(low, sampleNow.rgb);
            high = max(high, sampleNow.rgb);
            if (sampleNow.a <= 0.0) continue;
            hasSurface = true;

            if (!stationarySurface(p, size, sceneSize, sampleNow.a)) return false;
        }
    }
    // 共面细线可能整帧漏采。在邻域亮度变化可由近期波幅解释时，保留裁剪前的颜色。
    if (singleLayer) {
        historyColor = prior.rgb;
        return stableNeighbor && consistentChange;
    }
    // 分层轮廓要求两个深度层在两帧都能找到，颜色不能超出当前局部范围。
    historyColor = clamp(prior.rgb, low, high);
    return hasSurface && oldLayerPresent && newLayerPresent;
}
#endif

#ifdef ENGINE_PHASE_WINDOW
uniform sampler2D phase0;
uniform sampler2D phase1;
uniform sampler2D phase2;
uniform sampler2D phase3;
uniform sampler2D phase4;
uniform sampler2D phase5;
uniform sampler2D phase6;
uniform sampler2D phase7;
uniform bool phaseReady;

// 采样位置每八帧重复一次。直接积最近一轮，避免指数反馈把刚刚采到的相位看得更重。
bool phaseAverage(ivec2 pixel, out vec3 result)
{
    vec4 a = texelFetch(phase0, pixel, 0);
    vec4 b = texelFetch(phase1, pixel, 0);
    vec4 c = texelFetch(phase2, pixel, 0);
    vec4 d = texelFetch(phase3, pixel, 0);
    if (min(min(a.a, b.a), min(c.a, d.a)) < 0.0) return false;
    vec4 e = texelFetch(phase4, pixel, 0);
    vec4 f = texelFetch(phase5, pixel, 0);
    vec4 g = texelFetch(phase6, pixel, 0);
    vec4 h = texelFetch(phase7, pixel, 0);
    if (min(min(e.a, f.a), min(g.a, h.a)) < 0.0) return false;
    result = 0.125 * ((a.rgb + b.rgb) + (c.rgb + d.rgb) + (e.rgb + f.rgb) + (g.rgb + h.rgb));
    return true;
}
#endif

float luminanceChange(float current, vec3 history)
{
    float previous = dot(history, luma);
    return abs(current - previous) / max(0.01, max(abs(current), abs(previous)));
}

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
#ifdef ENGINE_PHASE_WINDOW
    vec3 meanColor;
    if (phaseReady && phaseAverage(pixel, meanColor)) {
        resolvedHistory.rgb = meanColor;
        feedback.rg = vec2(0.875, 8.0);
        return;
    }
#endif
    vec4 history = texelFetch(clippedHistory, pixel, 0);
    ivec2 sceneSize = textureSize(velocity, 0);
    ivec2 rasterPixel = clamp(ivec2(floor((TexCoords + jitterUV) * vec2(sceneSize))), ivec2(0), sceneSize - 1);
    vec4 motion = texelFetch(velocity, rasterPixel, 0);
    float speed = length(motion.rg * vec2(sceneSize));
    vec2 previousUV = TexCoords - motion.rg;
    ivec2 priorPixel = clamp(ivec2(floor(previousUV * vec2(size))), ivec2(0), size - 1);
    vec4 state = texelFetch(previousFeedback, priorPixel, 0);
    float samples = min(state.g, 7.0);
    float baseWeight = samples / (samples + 1.0);
    float relativeChange = luminanceChange(currentY, history.rgb);
#ifdef ENGINE_REACTIVE_HISTORY
    // 颜色裁剪可能已将旧高亮截到当前值。用裁剪前的历史也度量亮度突变。
    vec4 prior = texelFetch(unfilteredHistory, pixel, 0);
    relativeChange = max(relativeChange, luminanceChange(currentY, prior.rgb));
    // 两张遮罩都在稳定历史网格上，旧位置跟随背景运动并覆盖历史插值足迹。
    bool covered = useCurrentCoverage ? texelFetch(currentCoverage, pixel, 0).r > 0.0 :
        insideBounds(TexCoords, reactiveMin, reactiveMax);
    bool wasCovered = usePreviousCoverage ? textureLod(previousCoverage, previousUV, 0.0).r > 0.0 :
        insideBounds(previousUV, previousReactiveMin, previousReactiveMax);
    bool transparent = covered || wasCovered;
#ifdef ENGINE_MOVING_COVERAGE
    vec3 edgeHistory;
    if (!transparent && motion.b > 0.0 && speed >= stationarySpeed &&
        movingCoverage(pixel, size, sceneSize, current, motion, previousUV, edgeHistory)) {
        resolvedHistory.rgb = mix(current.rgb, edgeHistory, baseWeight);
        feedback.rg = vec2(baseWeight, samples + 1.0);
        return;
    }
#endif
#ifdef ENGINE_STATIC_COVERAGE
    // 有效的最近前景不一定落在 TAAU 的输出邻域内，必须单独检查。
    if (!transparent && speed < stationarySpeed && motion.b > 0.0 && sameLayer(motion.a, motion.b)) {
        float change = abs(sampleY - state.b);
        // 单次突变只能建立 5/8 的波幅，不能为同幅反向突变放行。旧峰每帧衰减 1/16。
        float observed = min(change, state.a + 0.625 * change);
        feedback.a = max(observed, state.a * 0.9375);
        float limit = 1.5 * state.a + 0.01;
        vec3 edgeColor;
        if ((history.a <= 0.0 || relativeChange > 0.001) && change <= limit &&
            stationaryCoverage(pixel, size, sceneSize, current, limit, edgeColor)) {
            resolvedHistory.rgb = mix(current.rgb, edgeColor, baseWeight);
            feedback.rg = vec2(baseWeight, samples + 1.0);
            return;
        }
    }
#endif
#endif
    if (history.a <= 0.0) {
#ifdef ENGINE_REACTIVE_HISTORY
        // 仅处理当前可见的移动前景。深度由近变远属解除遮挡，保持当前像素原色。
        if (!transparent && speed >= stationarySpeed && motion.b > 0.0 && sameLayer(current.a, motion.a) &&
            (prior.a <= 0.0 || prior.a > motion.b))
            resolvedHistory.rgb = movingEdgeColor(pixel, size, current, motion.rg);
#endif
        return;
    }
    // 常规路径只信任通过几何验证、颜色裁剪的历史，按速度和亮度差降权。
    float weight = baseWeight / (1.0 + speed / 8.0 + relativeChange);
#ifdef ENGINE_REACTIVE_HISTORY
    if (transparent) weight = min(weight, 0.125);
#endif
    resolvedHistory.rgb = mix(current.rgb, history.rgb, weight);
    feedback.rg = vec2(weight, samples + 1.0);
#endif
}
