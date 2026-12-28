#version 430 core

#include "screen_space_reflection_surface.glsl"

#ifdef ENGINE_SSR_COUNT_TILE

layout(location = 0) out vec4 tileCounts;
uniform sampler2D trace;

void main() {
    ivec2 extent = textureSize(trace, 0);
    ivec2 first = ivec2(gl_FragCoord.xy) * ENGINE_SSR_COUNT_TILE;
    ivec2 last = min(first + ENGINE_SSR_COUNT_TILE, extent);
    uvec2 counts = uvec2(0u);
    for (int y = first.y; y < last.y; ++y) {
        for (int x = first.x; x < last.x; ++x) {
            ivec2 pixel = ivec2(x, y);
            vec3 point, normal, incident;
            float roughness;
            if (!reflectionSurface(vec2(pixel) + .5, extent, point, normal, incident, roughness)) continue;
            if (texelFetch(trace, pixel, 0).a > 0.0) ++counts.x;
            else ++counts.y;
        }
    }
    // 单瓦片最多 256 项，两个整数可无损存进浮点附件。
    tileCounts = vec4(vec2(counts), 0.0, 0.0);
}

#else

layout(location = 0) out vec4 reflectedRadiance;
uniform sampler2D opaqueRadiance;
uniform mat4 projection;
uniform float nearPlane;
uniform float maxDistance;
uniform float thickness;

const int MAX_TRACE_LEVEL = 4;

vec2 projectPixel(vec3 point, ivec2 extent) {
    vec4 clip = projection * vec4(point, 1.0);
    return (clip.xy / clip.w * .5 + .5) * vec2(extent);
}

float rayDepth(vec2 inverseDepth, float t) {
    // 在屏幕线段上插值倒数视深，再换回与 Hi-Z 相同的正向视深。
    return 1.0 / mix(inverseDepth.x, inverseDepth.y, t);
}

float crossingDistance(float depth, vec2 inverseDepth, float begin, float end) {
    float beginDepth = rayDepth(inverseDepth, begin);
    float endDepth = rayDepth(inverseDepth, end);
    if (depth <= min(beginDepth, endDepth) || depth >= max(beginDepth, endDepth)) {
        return abs(depth - beginDepth) < abs(depth - endDepth) ? begin : end;
    }
    bool increasing = beginDepth < endDepth;
    for (int i = 0; i < 5; ++i) {
        float middle = .5 * (begin + end);
        if ((rayDepth(inverseDepth, middle) < depth) == increasing) begin = middle;
        else end = middle;
    }
    return .5 * (begin + end);
}

vec3 bilinearRadiance(vec2 uv, int level) {
    ivec2 last = textureSize(opaqueRadiance, level) - 1;
    vec2 texel = uv * vec2(last + 1) - .5;
    ivec2 lower = ivec2(floor(texel));
    ivec2 first = clamp(lower, ivec2(0), last);
    ivec2 second = clamp(lower + 1, ivec2(0), last);
    vec2 weight = fract(texel);
    vec3 bottom = mix(texelFetch(opaqueRadiance, first, level).rgb,
        texelFetch(opaqueRadiance, ivec2(second.x, first.y), level).rgb, weight.x);
    vec3 top = mix(texelFetch(opaqueRadiance, ivec2(first.x, second.y), level).rgb,
        texelFetch(opaqueRadiance, second, level).rgb, weight.x);
    return mix(bottom, top, weight.y);
}

vec3 filteredRadiance(vec2 uv, float roughness) {
    // RGBA32F 可能仅支持最近点采样。在着色器中完成双线性与相邻层插值。
    int lastLevel = textureQueryLevels(opaqueRadiance) - 1;
    float lod = roughness * float(lastLevel);
    int level = int(lod);
    return mix(bilinearRadiance(uv, level), bilinearRadiance(uv, min(level + 1, lastLevel)), fract(lod));
}

void main() {
    reflectedRadiance = vec4(0.0);
    ivec2 extent = textureSize(sceneDepthHierarchy, 0);
    vec2 pixel = gl_FragCoord.xy;
    vec3 point, normal, incident;
    float roughness;
    if (!reflectionSurface(pixel, extent, point, normal, incident, roughness)) return;
    vec3 direction = reflect(incident, normal);
    vec3 start = point + normal * .015 + direction * .025;
    float distanceLimit = maxDistance;
    if (direction.z > 0.0) distanceLimit = min(distanceLimit, (-nearPlane * 1.001 - start.z) / direction.z);
    if (start.z > -nearPlane || distanceLimit <= .025) return;
    vec3 end = start + direction * distanceLimit;

    vec2 origin = projectPixel(start, extent);
    vec2 delta = projectPixel(end, extent) - origin;
    float pixelLength = max(abs(delta.x), abs(delta.y));
    if (pixelLength <= 1.0) return;
    vec2 inverseDepth = 1.0 / vec2(-start.z, -end.z);
    ivec2 texel = ivec2(floor(origin));
    int coarseLevel = min(textureQueryLevels(sceneDepthHierarchy) - 1, MAX_TRACE_LEVEL);
    int level = coarseLevel;
    float exitAtLevel[MAX_TRACE_LEVEL + 1];
    float begin = 0.0;
    for (int step = 0; step < 160; ++step) {
        if (begin >= 1.0 || any(lessThan(texel, ivec2(0))) || any(greaterThanEqual(texel, extent))) break;
        // 父格仍覆盖当前位置时直接检查同层的下一个子格，只在离开父格时上升。
        while (level < coarseLevel) {
            if (begin < exitAtLevel[level + 1]) break;
            ++level;
        }

        ivec2 levelExtent = textureSize(sceneDepthHierarchy, level);
        ivec2 cell = min(texel >> level, levelExtent - 1);
        ivec2 lower = cell << level;
        // 末格覆盖奇数尾纹素，退出边界必须和 Hi-Z 的归约范围一致。
        ivec2 upper = (cell + 1) << level;
        if (cell.x == levelExtent.x - 1) upper.x = extent.x;
        if (cell.y == levelExtent.y - 1) upper.y = extent.y;
        vec2 border = mix(vec2(lower), vec2(upper), greaterThanEqual(delta, vec2(0.0)));
        float exitX = abs(delta.x) > 1e-6 ? (border.x - origin.x) / delta.x : 1.0;
        float exitY = abs(delta.y) > 1e-6 ? (border.y - origin.y) / delta.y : 1.0;
        float finish = max(begin, min(1.0, min(exitX, exitY)));
        vec2 depthBounds = texelFetch(sceneDepthHierarchy, cell, level).rg;
        float startDepth = rayDepth(inverseDepth, begin);
        float finishDepth = rayDepth(inverseDepth, finish);
        // 厚度沿视线延伸到表面后方。整段仍在表面前方时不能命中。
        bool overlaps = finish > begin && depthBounds.r > 0.0 &&
            max(startDepth, finishDepth) >= depthBounds.r && min(startDepth, finishDepth) <= depthBounds.g + thickness;
        if (overlaps && level > 0) {
            exitAtLevel[level] = finish;
            --level;
            continue;
        }
        if (overlaps) {
            float crossing = crossingDistance(depthBounds.r, inverseDepth, begin, finish);
            vec2 hit = origin + crossing * delta;
            float mismatch = abs(rayDepth(inverseDepth, crossing) - depthBounds.r);
            if (length(hit - pixel) > 1.5 && mismatch < thickness) {
                vec4 hitSurface = texelFetch(normalRoughness, cell, 0);
                if (hitSurface.a >= .5 && dot(reflectionViewNormal(hitSurface.rg), -direction) > .015) {
                    vec2 uv = (vec2(cell) + .5) / vec2(extent);
                    vec2 edge = min(uv, 1.0 - uv);
                    float distance = length(reflectionViewPosition(hit, depthBounds.r, extent) - point);
                    float confidence = smoothstep(0.0, .08, min(edge.x, edge.y)) *
                        (1.0 - smoothstep(.55, 1.0, distance / maxDistance)) *
                        (1.0 - smoothstep(.35, 1.0, mismatch / thickness)) *
                        (1.0 - smoothstep(.75 * roughnessLimit, roughnessLimit, roughness));
                    if (confidence <= 0.0) return;
                    reflectedRadiance = vec4(filteredRadiance(uv, roughness), confidence);
                    return;
                }
            }
        }
        if (finish >= 1.0) break;
        // 直接跨入出口另一侧的整数格。近乎平行的射线只加浮点步长会被舍回原格。
        // 未出界的轴留在当前格，过角点时两轴一起前进。
        texel = clamp(ivec2(floor(origin + finish * delta)), lower, upper - 1);
        if (exitX <= exitY) texel.x = delta.x < 0.0 ? lower.x - 1 : upper.x;
        if (exitY <= exitX) texel.y = delta.y < 0.0 ? lower.y - 1 : upper.y;
        begin = finish;
    }
}

#endif
