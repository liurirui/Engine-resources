#version 330 core
in vec2 TexCoords;
out vec4 reprojected;
uniform sampler2D currentHistory;
uniform sampler2D previousHistory;
uniform sampler2D velocity;
uniform sampler2D validity;
uniform vec2 jitterUV;

void main()
{
    reprojected = vec4(0.0);
    ivec2 sceneSize = textureSize(velocity, 0);
    ivec2 historySize = textureSize(currentHistory, 0);
    ivec2 pixel = clamp(ivec2(floor((TexCoords + jitterUV) * vec2(sceneSize))), ivec2(0), sceneSize - 1);
    ivec2 stablePixel = clamp(ivec2(floor(TexCoords * vec2(historySize))), ivec2(0), historySize - 1);
    float currentDepth = texelFetch(currentHistory, stablePixel, 0).a;
    if (currentDepth <= 0.0) return;
#ifdef ENGINE_FOREGROUND_MOTION
    vec4 foreground = texelFetch(velocity, pixel, 0);
    // 邻域前景与中心明显分层时，仅采用当前重建，避免在新露出的背景上写入前景历史。
    if (foreground.z <= 0.0 || abs(currentDepth - foreground.w) > 0.01 + 0.01 * currentDepth) return;
#else
    if (texelFetch(validity, pixel, 0).r < 0.5) return;
#endif
    // 速度是稳定坐标的当前减前帧，只在选取当前速度纹素时使用光栅抖动。
    vec2 previousUV = TexCoords - texelFetch(velocity, pixel, 0).rg;
    if (!all(greaterThanEqual(previousUV, vec2(0.0))) || !all(lessThan(previousUV, vec2(1.0)))) return;
    float previousDepth = texelFetch(previousHistory, ivec2(floor(previousUV * vec2(historySize))), 0).a;
    if (previousDepth <= 0.0) return;
#ifdef ENGINE_FOREGROUND_MOTION
    // TAA 与 TAAU 的速度均以稳定 UV 表示。只在前一帧的历史网格上拆分双线性足迹。
    vec2 index = previousUV * vec2(historySize) - 0.5;
    ivec2 base = ivec2(floor(index));
    vec2 f = fract(index);
    // 最近纹素仍负责后续深度判定。剔除与该层不相容的颜色，避免前景渗入新露出的背景。
    float tolerance = 0.01 + 0.01 * previousDepth;
    vec3 sum = vec3(0.0);
    float total = 0.0;
    for (int y = 0; y < 2; ++y) {
        for (int x = 0; x < 2; ++x) {
            ivec2 tap = clamp(base + ivec2(x, y), ivec2(0), historySize - 1);
            vec4 sampleValue = texelFetch(previousHistory, tap, 0);
            if (sampleValue.a <= 0.0 || abs(sampleValue.a - previousDepth) > tolerance) continue;
            float weight = (x == 0 ? 1.0 - f.x : f.x) * (y == 0 ? 1.0 - f.y : f.y);
            sum += weight * sampleValue.rgb;
            total += weight;
        }
    }
    if (total > 0.0) reprojected = vec4(sum / total, previousDepth);
#else
    reprojected = vec4(texture(previousHistory, previousUV).rgb, previousDepth);
#endif
}
