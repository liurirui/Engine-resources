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

// 按捕获时的抖动偏移将稳定像素映回光栅。返回表面自身的 UV 速度和预期前视深，零深度表示无效。
vec3 surfaceAt(ivec2 pixel, ivec2 size, ivec2 sceneSize)
{
    vec2 uv = (vec2(pixel) + 0.5) / vec2(size) + jitterUV;
    ivec2 tap = clamp(ivec2(floor(uv * vec2(sceneSize))), ivec2(0), sceneSize - 1);
    vec4 valid = texelFetch(surfaceValidity, tap, 0);
    if (valid.r < 0.5) return vec3(0.0);
    uvec3 bytes = uvec3(round(valid.gba * 255.0));
    float expected = uintBitsToFloat((bytes.x << 24u) | (bytes.y << 16u) | (bytes.z << 8u));
    return vec3(texelFetch(surfaceMotion, tap, 0).rg, expected);
}
#endif

#ifdef ENGINE_MOVING_COVERAGE
// 对连续运动的覆盖历史用五次双线性采样近似 Catmull-Rom。
// 中间两列/行合并，省去四角很小的权重后归一化，避免反复双线性过滤抹平窗棂。
vec3 sampleCoverage(vec2 uv, vec2 size)
{
    vec2 pos = uv * size - 0.5;
    vec2 base = floor(pos) + 0.5;
    vec2 t = fract(pos);
    vec2 left = -0.5 * t * (1.0 - t) * (1.0 - t);
    vec2 right = -0.5 * t * t * (1.0 - t);
    vec2 mid = 1.0 - left - right;
    vec2 offset = t * (0.5 + t * (2.0 - 1.5 * t)) / mid;
    vec2 c = (base + offset) / size;
    vec2 a = (base - 1.0) / size;
    vec2 b = (base + 2.0) / size;
    vec3 sum = mid.x * mid.y * textureLod(coverageHistory, c, 0.0).rgb;
    sum += mid.y * (left.x * textureLod(coverageHistory, vec2(a.x, c.y), 0.0).rgb +
                   right.x * textureLod(coverageHistory, vec2(b.x, c.y), 0.0).rgb);
    sum += mid.x * (left.y * textureLod(coverageHistory, vec2(c.x, a.y), 0.0).rgb +
                   right.y * textureLod(coverageHistory, vec2(c.x, b.y), 0.0).rgb);
    return sum / (mid.x + mid.y - mid.x * mid.y);
}

// 轮廓沿最近前景回查。超过半个输出像素的相对位移会改变前后景的覆盖关系。
bool followsForeground(vec3 surface, vec2 motion, ivec2 size)
{
    return surface.z > 0.0 && length((surface.xy - motion) * vec2(size)) <= 0.5;
}

bool hasCenterHistory(ivec2 previousPixel, float expected, float expectedFront)
{
    float previousZ = texelFetch(coverageHistory, previousPixel, 0).a;
    if (sameLayer(previousZ, expected)) return true;
    // 旧遮挡物比当前表面更近，且当前前景也无法解释它，视为真实解除遮挡。
    if (previousZ < expected && !sameLayer(previousZ, expectedFront)) return false;
    // 抖动可能让中心换层。只查中心表面自身的对应点，邻域可以同时出现窗棂、栏杆和墙面。
    for (int y = -1; y <= 1; ++y) {
        for (int x = -1; x <= 1; ++x) {
            float z = texelFetch(coverageHistory, previousPixel + ivec2(x, y), 0).a;
            if (sameLayer(z, expected)) return true;
        }
    }
    return false;
}

bool movingCoverage(ivec2 pixel, ivec2 size, ivec2 sceneSize, vec4 current,
                    vec4 front, vec2 previousUV, out vec3 color)
{
    ivec2 previousPixel = ivec2(floor(previousUV * vec2(size)));
    if (any(lessThan(previousPixel, ivec2(1))) || any(greaterThanEqual(previousPixel, size - 1))) return false;
    vec3 center = surfaceAt(pixel, size, sceneSize);
    if (current.a <= 0.0 || !followsForeground(center, front.rg, size)) return false;
    if (!hasCenterHistory(previousPixel, center.z, front.b)) return false;
    vec3 low = current.rgb;
    vec3 high = current.rgb;
    float farDepth = current.a;
    ivec2 farPixel = pixel;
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
    // 共面纹理细线也需要累积。有独立远层时，额外检查它相对前景的运动。
    if (farDepth > current.a && !sameLayer(front.a, farDepth) &&
        !followsForeground(surfaceAt(farPixel, size, sceneSize), front.rg, size)) return false;
    color = clamp(sampleCoverage(previousUV, vec2(size)), low, high);
    return true;
}
#endif

#ifdef ENGINE_STATIC_COVERAGE

bool stationarySurface(ivec2 p, ivec2 size, ivec2 sceneSize, float currentDepth)
{
    // 沿视线运动的表面可能几乎没有屏幕位移，仍需核对它自己的前帧视深。
    vec3 surface = surfaceAt(p, size, sceneSize);
    return length(surface.xy * vec2(sceneSize)) < stationarySpeed && sameLayer(currentDepth, surface.z);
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
    if (!transparent && motion.b > 0.0 &&
        movingCoverage(pixel, size, sceneSize, current, motion, previousUV, edgeHistory)) {
        // 已通过几何验证且限于本帧邻域。单次亮度差可能来自细线采样相位，不能据此丢掉覆盖率。
        float weight = baseWeight / (1.0 + speed / 8.0);
        resolvedHistory.rgb = mix(current.rgb, edgeHistory, weight);
        feedback.rg = vec2(weight, samples + 1.0);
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
