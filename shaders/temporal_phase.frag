#version 330 core
in vec2 TexCoords;
out vec4 phaseSample;
#ifdef ENGINE_PHASE_AVERAGE
uniform sampler2D phase0;
uniform sampler2D phase1;
uniform sampler2D phase2;
uniform sampler2D phase3;
uniform sampler2D phase4;
uniform sampler2D phase5;
uniform sampler2D phase6;
uniform sampler2D phase7;

// 采样位置每八帧重复一次。直接积最近一轮，避免指数反馈把刚刚采到的相位看得更重。
bool phaseAverage(ivec2 pixel, out vec3 result)
{
    vec4 a = texelFetch(phase0, pixel, 0);
    if (a.a < 0.0) return false;
    vec4 b = texelFetch(phase1, pixel, 0);
    vec4 c = texelFetch(phase2, pixel, 0);
    vec4 d = texelFetch(phase3, pixel, 0);
    if (min(b.a, min(c.a, d.a)) < 0.0) return false;
    vec4 e = texelFetch(phase4, pixel, 0);
    vec4 f = texelFetch(phase5, pixel, 0);
    vec4 g = texelFetch(phase6, pixel, 0);
    vec4 h = texelFetch(phase7, pixel, 0);
    if (min(min(e.a, f.a), min(g.a, h.a)) < 0.0) return false;
    result = 0.125 * ((a.rgb + b.rgb) + (c.rgb + d.rgb) + (e.rgb + f.rgb) + (g.rgb + h.rgb));
    return true;
}

void main()
{
    ivec2 size = textureSize(phase0, 0);
    ivec2 pixel = clamp(ivec2(TexCoords * vec2(size)), ivec2(0), size - 1);
    vec3 meanColor;
    phaseSample = phaseAverage(pixel, meanColor) ? vec4(meanColor, 1.0) : vec4(0.0);
}
#else
uniform sampler2D currentHistory;
uniform sampler2D rasterScene;
uniform sampler2D previousPhase;
uniform sampler2D foregroundMotion;
uniform sampler2D surfaceMotion;
uniform sampler2D surfaceValidity;
uniform vec2 jitterUV;
uniform bool hasPhase;
uniform sampler2D currentCoverage;
uniform sampler2D previousCoverage;
uniform bool useCurrentCoverage;
uniform bool usePreviousCoverage;
uniform vec2 rejectMin;
uniform vec2 rejectMax;

// 与透明覆盖使用相同的位移上限，单位为输出像素每帧。
uniform float maxDrift;

bool stationary(vec4 sampleNow, ivec2 p, vec2 size)
{
    // 扩张速度用于识别近处遮挡物。单看它会漏掉后方的运动，中心还要独立核对。
    vec4 front = texelFetch(foregroundMotion, p, 0);
    if (front.a > 0.0 && (front.b <= 0.0 || length(front.rg * size) >= maxDrift ||
        abs(front.a - front.b) > 0.01 + 0.01 * front.a)) return false;
    if (sampleNow.a <= 0.0) return true;
    vec4 valid = texelFetch(surfaceValidity, p, 0);
    if (valid.r < 0.5 || length(texelFetch(surfaceMotion, p, 0).rg * size) >= maxDrift) return false;
    uvec3 bytes = uvec3(round(valid.gba * 255.0));
    float expected = uintBitsToFloat((bytes.x << 24u) | (bytes.y << 16u) | (bytes.z << 8u));
    return expected > 0.0 && abs(sampleNow.a - expected) <= 0.01 + 0.01 * sampleNow.a;
}

bool matchingDepth(float a, float b)
{
    return (a > 0.0) == (b > 0.0) && abs(a - b) <= 0.01 + 0.01 * a;
}

bool matchingColor(vec3 a, vec3 b)
{
    return all(lessThanEqual(abs(a - b), 0.01 + 0.05 * max(abs(a), abs(b))));
}

// 微移时，同一相位的采样点也会掠过细线。核对两层的深度，并要求旧层中有颜色稳定的邻点，
// 防止把整块表面消失或变色当成采样变化。当前邻域的对比度还须能解释旧颜色。
bool explainsEdge(ivec2 pixel, ivec2 size, ivec2 sceneSize, vec4 current, vec4 previous)
{
    bool oldPresent = false;
    bool newPresent = false;
    vec3 low = current.rgb;
    vec3 high = current.rgb;
    for (int y = -1; y <= 1; ++y) {
        for (int x = -1; x <= 1; ++x) {
            ivec2 q = clamp(pixel + ivec2(x, y), ivec2(0), size - 1);
            vec4 now = texelFetch(currentHistory, q, 0);
            vec4 then = texelFetch(previousPhase, q, 0);
            if (size == sceneSize) now.rgb = mix(now.rgb, texelFetch(rasterScene, q, 0).rgb, 0.5);
            if (then.a < 0.0 || !matchingDepth(then.a, now.a)) continue;
            oldPresent = oldPresent || (matchingDepth(then.a, previous.a) && matchingColor(then.rgb, now.rgb));
            newPresent = newPresent || matchingDepth(now.a, current.a);
            low = min(low, now.rgb);
            high = max(high, now.rgb);
        }
    }
    vec3 margin = (high - low) * 0.25;
    return oldPresent && newPresent && matchingColor(previous.rgb, clamp(previous.rgb, low - margin, high + margin));
}

void main()
{
    ivec2 size = textureSize(currentHistory, 0);
    ivec2 pixel = clamp(ivec2(TexCoords * vec2(size)), ivec2(0), size - 1);
    vec4 sampleNow = texelFetch(currentHistory, pixel, 0);
    ivec2 sceneSize = textureSize(surfaceMotion, 0);
    vec2 uv = (vec2(pixel) + 0.5) / vec2(size) + jitterUV;
    ivec2 p = clamp(ivec2(floor(uv * vec2(sceneSize))), ivec2(0), sceneSize - 1);

    // 符号标记本次能否入窗。失配时仍记录本次真实颜色和深度，供下一轮重新判断。
    // 原生网格的八个光栅样本都落在同一输出像素内，取等量的点样本与双线性样本。
    // 保留亚像素对比度，同时减轻有限样本对细线的漏采以及进入稳定窗口时的锐度跳变。
    // TAAU 需要跨网格重建，沿用已映射到显示像素中心的输入。
    if (size == sceneSize) sampleNow.rgb = mix(sampleNow.rgb, texelFetch(rasterScene, p, 0).rgb, 0.5);

    // RGBA16F 无法记录超出量程的 HDR 或深度。保留常规全精度反馈，不能用饱和后的值验证下一轮。
    if (any(isnan(sampleNow)) || any(greaterThan(abs(sampleNow), vec4(65504.0)))) {
        phaseSample = vec4(0.0, 0.0, 0.0, -65504.0);
        return;
    }
    bool rejected = all(greaterThanEqual(TexCoords, rejectMin)) && all(lessThanEqual(TexCoords, rejectMax));
    if (useCurrentCoverage && texelFetch(currentCoverage, pixel, 0).r > 0.0) rejected = true;
    if (usePreviousCoverage && texelFetch(previousCoverage, pixel, 0).r > 0.0) rejected = true;
    bool eligible = !rejected && stationary(sampleNow, p, vec2(size));
    if (hasPhase && eligible) {
        vec4 prior = texelFetch(previousPhase, pixel, 0);
        float z = prior.a < 0.0 ? -prior.a - 1.0 : prior.a;
        eligible = prior.a > -65504.0 && matchingDepth(z, sampleNow.a) && matchingColor(sampleNow.rgb, prior.rgb);
        if (!eligible && prior.a > 0.0 && sampleNow.a > 0.0 &&
            any(notEqual(texelFetch(surfaceMotion, p, 0).rg, vec2(0.0))))
            eligible = explainsEdge(pixel, size, sceneSize, sampleNow, prior);
    }
    phaseSample = vec4(sampleNow.rgb, eligible ? sampleNow.a : -1.0 - sampleNow.a);
}
#endif
