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
#ifdef ENGINE_MOVING_COVERAGE
uniform bool slowTransparency;
#endif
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
uniform sampler2D phaseAverage;
uniform bool phaseReady;
uniform sampler2D currentPhase;
uniform bool hasCurrentPhase;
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

// 每个轴取 [-2, 3] 上的六点拉格朗日插值。外侧两对分别在距中央区间一、两个像素处。
// 中央两点由权重和与一阶矩反推，合并为一次双线性采样。这样即使加强旁瓣，
// 常量仍为常量，线性斜坡也恰好落在 t，避免连续重投影时位置误差逐帧积累。
vec3 sampleCoverage(vec2 uv, vec2 size)
{
    vec2 pos = uv * size - 0.5;
    vec2 base = floor(pos) + 0.5;
    vec2 t = fract(pos);
    vec2 u = t * (1.0 - t);
    vec2 inner = u * (6.0 + u) / 24.0;
    vec2 outer = u * (2.0 + u) / 120.0;
    // 对称的四阶差分补偿重复插值损失，反对称的五阶差分修正非对称相位。
    // 整数位置无需补偿，半像素处只保留对称项。增益受移动细线覆盖误差和条纹对比度约束。
    vec2 detail = 0.037 * u;
    vec2 skew = 0.01 * u * (0.5 - t);
    vec2 farLeft = outer * (3.0 - t) + detail + skew;
    vec2 farRight = outer * (2.0 + t) + detail - skew;
    vec2 left = -inner * (2.0 - t) - 3.0 * detail - 5.0 * skew;
    vec2 right = -inner * (1.0 + t) - 3.0 * detail + 5.0 * skew;
    vec2 mid = 1.0 - left - right - farLeft - farRight;
    vec2 offset = (t + left - 2.0 * right + 2.0 * farLeft - 3.0 * farRight) / mid;
    vec2 c = (base + offset) / size;
    // 两轴分别补偿，扣除重复的中心项。共九次采样，斜向运动不会把两轴的增益相乘。
    vec3 sum = (mid.x + mid.y - 1.0) * textureLod(coverageHistory, c, 0.0).rgb;
    sum += left.x * textureLod(coverageHistory, vec2((base.x - 1.0) / size.x, c.y), 0.0).rgb;
    sum += right.x * textureLod(coverageHistory, vec2((base.x + 2.0) / size.x, c.y), 0.0).rgb;
    sum += left.y * textureLod(coverageHistory, vec2(c.x, (base.y - 1.0) / size.y), 0.0).rgb;
    sum += right.y * textureLod(coverageHistory, vec2(c.x, (base.y + 2.0) / size.y), 0.0).rgb;
    sum += farLeft.x * textureLod(coverageHistory, vec2((base.x - 2.0) / size.x, c.y), 0.0).rgb;
    sum += farRight.x * textureLod(coverageHistory, vec2((base.x + 3.0) / size.x, c.y), 0.0).rgb;
    sum += farLeft.y * textureLod(coverageHistory, vec2(c.x, (base.y - 2.0) / size.y), 0.0).rgb;
    sum += farRight.y * textureLod(coverageHistory, vec2(c.x, (base.y + 3.0) / size.y), 0.0).rgb;
    return sum;
}

// 轮廓沿最近前景回查。超过半个输出像素的相对位移会改变前后景的覆盖关系。
bool followsForeground(vec3 surface, vec2 motion, ivec2 size)
{
    return surface.z > 0.0 && length((surface.xy - motion) * vec2(size)) <= 0.5;
}

// 连续几何也可能突然熄灯。只在亮度突变超过既有波幅时，检查同层邻点是否一起变亮或变暗。
// 只变化一两个采样点的亚像素线条仍走覆盖率累积。
bool lightingChanged(ivec2 pixel, ivec2 previousPixel, ivec2 size, vec4 current, float expected, vec4 state)
{
    float nowY = dot(current.rgb, luma);
    float delta = nowY - state.b;
    if (abs(delta) <= max(1.5 * state.a, 0.02 + 0.5 * max(nowY, state.b))) return false;
    int count = 0;
    for (int y = -1; y <= 1; ++y) {
        for (int x = -1; x <= 1; ++x) {
            ivec2 offset = ivec2(x, y);
            vec4 now = texelFetch(currentHistory, clamp(pixel + offset, ivec2(0), size - 1), 0);
            if (!sameLayer(now.a, current.a) ||
                !sameLayer(texelFetch(coverageHistory, previousPixel + offset, 0).a, expected)) continue;
            vec4 old = texelFetch(previousFeedback, previousPixel + offset, 0);
            float change = (dot(now.rgb, luma) - old.b) * sign(delta);
            if (change <= max(0.5 * abs(delta), 1.5 * old.a)) return false;
            ++count;
        }
    }
    return count >= 4;
}

bool movingCoverage(ivec2 pixel, ivec2 size, ivec2 sceneSize, vec4 current,
                    vec4 front, vec2 previousUV, vec4 state, out vec3 color, out float confidence, out bool reset)
{
    reset = false;
    ivec2 previousPixel = ivec2(floor(previousUV * vec2(size)));
    if (any(lessThan(previousPixel, ivec2(1))) || any(greaterThanEqual(previousPixel, size - 1))) return false;
    vec3 center = surfaceAt(pixel, size, sceneSize);
    if (current.a <= 0.0 || !followsForeground(center, front.rg, size)) return false;
    float previousZ = texelFetch(coverageHistory, previousPixel, 0).a;
    bool foundCurrent = sameLayer(previousZ, center.z);
    if (foundCurrent && lightingChanged(pixel, previousPixel, size, current, center.z, state)) {
        reset = true;
        return false;
    }
    // 窗格里可能同时出现栏杆、窗框和墙。上一帧中心的遮挡物未必是本帧最近的那一层。
    // 让本帧邻点用自己的前视深证明旧层仍可见，不能只凭颜色接近放行。
    bool oldVisible = foundCurrent || sameLayer(previousZ, front.b);
    float separation = length((center.xy - front.rg) * vec2(size));
    vec3 low = current.rgb;
    vec3 high = current.rgb;
    float farDepth = current.a;
    ivec2 farPixel = pixel;
    for (int y = -1; y <= 1; ++y) {
        for (int x = -1; x <= 1; ++x) {
            ivec2 p = clamp(pixel + ivec2(x, y), ivec2(0), size - 1);
            vec4 sampleNow = texelFetch(currentHistory, p, 0);
            // 中心在多层轮廓间切换时，在旧邻域里寻找当前表面。
            if (!foundCurrent)
                foundCurrent = sameLayer(texelFetch(coverageHistory, previousPixel + ivec2(x, y), 0).a, center.z);
            if (!oldVisible && sampleNow.a > 0.0) {
                vec3 neighbor = surfaceAt(p, size, sceneSize);
                oldVisible = sameLayer(previousZ, neighbor.z) && followsForeground(neighbor, front.rg, size);
            }
            if (sampleNow.a > farDepth) {
                farDepth = sampleNow.a;
                farPixel = p;
            }
            low = min(low, sampleNow.rgb);
            high = max(high, sampleNow.rgb);
        }
    }
    // 共面纹理细线也需要累积。有独立远层时，额外检查它相对前景的运动。
    if (!oldVisible && previousZ < center.z) return false;
    // 细线和缝隙都可能在前一帧完全漏采。只在旧层仍在、相对位移很小且有明暗边界时
    // 重建覆盖率。新物体或瞬移会在前面的表面速度验证时被拒绝。
    if (!foundCurrent && (!oldVisible || separation >= 0.125 || dot(high - low, luma) <= 0.02)) return false;
    if (farDepth > current.a && !sameLayer(front.a, farDepth)) {
        vec3 farSurface = surfaceAt(farPixel, size, sceneSize);
        if (!followsForeground(farSurface, front.rg, size)) return false;
        separation = max(separation, length((farSurface.xy - front.rg) * vec2(size)));
    }
    // 共同平移和旋转仍有可靠的重投影。决定可信度的是表面间相对速度和历史连续性。
    // 慢速平移时，两层都几乎静止。以八分之一像素为下限，避免微小速度差被除法放大。
    float referenceSpeed = clamp(length(front.rg * vec2(size)), 0.125, 1.0);
    confidence = (1.0 - smoothstep(0.04, 0.22, separation / referenceSpeed)) * smoothstep(1.0, 8.0, state.g);
    vec3 historyColor = max(sampleCoverage(previousUV, vec2(size)), vec3(0.0));
    // 用已观测的波幅放宽颜色盒。当前邻域已变为纯色时不扩张，以免残留消失的细线。
    vec3 margin = min(vec3(state.a), 0.5 * (high - low));
    color = clamp(historyColor, max(low - confidence * margin, vec3(0.0)), high + confidence * margin);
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
#if defined(ENGINE_STATIC_COVERAGE) || defined(ENGINE_MOVING_COVERAGE)
    if (phaseReady) {
        vec4 meanColor = texelFetch(phaseAverage, pixel, 0);
        if (meanColor.a > 0.0) {
            resolvedHistory.rgb = meanColor.rgb;
            feedback.rg = vec2(0.875, 8.0);
#ifdef ENGINE_STATIC_COVERAGE
            // 停下后，运动反馈最多还代表额外的 16 次采样。分四帧释放这部分权重，
            // 避免刚凑齐静止窗口时，远景纹理在一帧内突然变锐。
            float age = texelFetch(previousFeedback, pixel, 0).g;
            if (age > 8.0) {
                float remaining = max(0.0, age - 8.0 - 4.0);
                float weight = remaining / (age - 8.0);
                resolvedHistory.rgb = mix(meanColor.rgb, texelFetch(coverageHistory, pixel, 0).rgb, weight);
                feedback.rg = vec2(mix(0.875, 1.0, weight), 8.0 + remaining);
            }
#endif
            feedback.a = min(abs(sampleY - dot(meanColor.rgb, luma)), 65504.0);
            return;
        }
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
#if defined(ENGINE_STATIC_COVERAGE) || defined(ENGINE_MOVING_COVERAGE)
    vec3 edgeHistory;
    float confidence;
    bool reset = false;
    // 停下时延续已收敛的运动历史，直到每个像素重新得到完整相位窗口。
#ifdef ENGINE_STATIC_COVERAGE
    bool accumulate = state.g > 8.0 && speed < stationarySpeed;
#else
    bool accumulate = true;
    // 静态透明表面与背景都只移动了亚像素时，覆盖范围也可累积。缺少可见遮罩时保持保守行为。
    if (slowTransparency && useCurrentCoverage && usePreviousCoverage && length(motion.rg * vec2(size)) < 0.25)
        transparent = false;
#endif
    if (accumulate && !transparent && motion.b > 0.0 &&
        movingCoverage(pixel, size, sceneSize, current, motion, previousUV, state, edgeHistory, confidence, reset)) {
        // 稳定运动采用较长的时间常数。快速掠过和不同层的相对运动仍然降低历史权重。
        float reliable = confidence * (1.0 - smoothstep(3.0, 12.0, speed));
        float weight = mix(baseWeight / (1.0 + speed / 8.0), 0.955, reliable);
        // 点样本离像素中心越远，直接混入引起的相位偏移越大。接近中心时多保留其细节。
        vec4 phase = texelFetch(currentPhase, pixel, 0);
        vec3 sampleColor = hasCurrentPhase && phase.a > -65504.0 ? phase.rgb : current.rgb;
        vec2 jitter = abs(jitterUV * vec2(sceneSize));
        float phaseWeight = 1.0 - smoothstep(0.0, 0.5, max(jitter.x, jitter.y));
#ifdef ENGINE_STATIC_COVERAGE
        // 停下后直接用静止相位样本。采满并核对两轮八相位期间，每帧至少更新 1/16，
        // 避免继承过长的运动历史，也避免过度放大单个抖动相位。
        weight = min(weight, 15.0 / 16.0);
        phaseWeight = 1.0;
#endif
        resolvedHistory.rgb = mix(mix(current.rgb, sampleColor, phaseWeight * reliable), edgeHistory, weight);
        feedback.rg = vec2(weight, min(state.g + 1.0, 24.0));
        feedback.a = max(0.875 * state.a, abs(sampleY - state.b));
        return;
    }
    if (reset) return;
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
