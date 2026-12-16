#version 330 core
in vec2 TexCoords;
out vec4 phaseSample;
uniform sampler2D currentHistory;
uniform sampler2D rasterScene;
uniform sampler2D previousPhase;
uniform sampler2D foregroundMotion;
uniform sampler2D surfaceMotion;
uniform sampler2D surfaceValidity;
uniform vec2 jitterUV;
uniform bool hasPhase;
uniform vec2 rejectMin;
uniform vec2 rejectMax;

// 一轮八个采样位置的累计位移最多为 1/4 个像素，超出后必须依靠运动矢量重投影。
const float maxDrift = 0.25 / 8.0;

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
    bool eligible = !rejected && stationary(sampleNow, p, vec2(size));
    if (hasPhase && eligible) {
        vec4 prior = texelFetch(previousPhase, pixel, 0);
        float z = prior.a < 0.0 ? -prior.a - 1.0 : prior.a;
        vec3 tolerance = 0.01 + 0.05 * max(abs(sampleNow.rgb), abs(prior.rgb));
        eligible = prior.a > -65504.0 && (z > 0.0) == (sampleNow.a > 0.0) && abs(z - sampleNow.a) <= 0.01 + 0.01 * z &&
            all(lessThanEqual(abs(sampleNow.rgb - prior.rgb), tolerance));
    }
    phaseSample = vec4(sampleNow.rgb, eligible ? sampleNow.a : -1.0 - sampleNow.a);
}
