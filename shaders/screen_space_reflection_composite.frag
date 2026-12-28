#version 420 core

#include "screen_space_reflection_surface.glsl"

layout(location = 0) out vec4 sceneColor;
uniform sampler2D opaqueColor;
uniform sampler2D trace;
uniform sampler2D probeSpecular;
uniform sampler2D reflectionResponse;

// RGB 是已乘命中置信度的辐亮度，A 是可由屏幕反射替换的探针份额。
// 未命中样本仍占据反射范围的一部分，不能只用命中权重归一化。
vec4 weightedTrace(ivec2 pixel) {
    vec4 hit = texelFetch(trace, pixel, 0);
    return vec4(hit.rgb * hit.a, hit.a);
}

vec4 resolveReflection(ivec2 pixel) {
    ivec2 extent = textureSize(trace, 0);
    vec3 point, normal, incident;
    float roughness;
    if (!reflectionSurface(vec2(pixel) + .5, extent, point, normal, incident, roughness)) return vec4(0.0);

    vec4 sum = weightedTrace(pixel);
    // 辐亮度按粗糙度选 mip 只能滤颜色。按 GGX 的粗糙度平方估计屏幕覆盖半径，
    // 锐利镜面保留单条射线，远端限制搜索范围，避免抹掉局部倒影。
    float radius = min(24.0, .1 * float(extent.y) * max(roughness * roughness - .025, 0.0));
    if (radius < 1.0) return sum;

    // 对称的圆盘采样，不随帧号变化。按接收平面距离而非视深差判断邻域，
    // 让斜视地面沿着坡面连续，同时排除前景和不同材质。
    const vec2 disk[8] = vec2[8](vec2(.22,.08), vec2(-.18,.36), vec2(-.45,-.26), vec2(.46,-.40),
        vec2(.56,.46), vec2(-.48,.68), vec2(-.89,.13), vec2(.09,.94));
    float pixelSize = -2.0 * point.z * inverseProjection[1][1] / float(extent.y);
    float total = 1.0;
    for (int i = 0; i < 16; ++i) {
        vec2 offset = disk[i / 2] * (i % 2 == 0 ? radius : -radius);
        ivec2 neighbor = pixel + ivec2(round(offset));
        if (any(lessThan(neighbor, ivec2(0))) || any(greaterThanEqual(neighbor, extent))) continue;
        vec4 surface = texelFetch(normalRoughness, neighbor, 0);
        float depth = texelFetch(sceneDepthHierarchy, neighbor, 0).r;
        if (surface.a < .5 || depth <= 0.0 || surface.b >= roughnessLimit) continue;
        vec3 samplePoint = reflectionViewPosition(vec2(neighbor) + .5, depth, extent);
        float separation = abs(dot(samplePoint - point, normal)) / pixelSize;
        float weight = 1.0 - smoothstep(.5, 2.0, separation);
        weight *= smoothstep(.90, .99, dot(normal, reflectionViewNormal(surface.rg)));
        weight *= 1.0 - smoothstep(.04, .14, abs(roughness - surface.b));
        weight *= 1.0 - .8 * dot(disk[i / 2], disk[i / 2]);
        sum += weight * weightedTrace(neighbor);
        total += weight;
    }
    return sum / total;
}

void main() {
    ivec2 pixel = ivec2(gl_FragCoord.xy);
    sceneColor = texelFetch(opaqueColor, pixel, 0);
    vec4 hit = resolveReflection(pixel);
    if (hit.a <= 0.0) return;

    vec3 probe = texelFetch(probeSpecular, pixel, 0).rgb;
    vec3 reflected = hit.rgb * texelFetch(reflectionResponse, pixel, 0).rgb;
    // 只替换探针镜面份额，保留不透明图中的直射、环境漫反射、自发光和 alpha。
    sceneColor.rgb += reflected - hit.a * probe;
}
