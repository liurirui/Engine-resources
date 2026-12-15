#version 420 core
uniform sampler2D expandedNear;
uniform sampler2D expandedDepth;
uniform sampler2D farLayer;
uniform sampler2D layerDepth;
uniform float maxRadius;
uniform vec2 pixelsPerDisplay;
layout(location = 0) out vec4 blurredNear;
layout(location = 1) out vec4 blurredFar;
layout(location = 2) out vec4 blurredDepth;

const vec2 apertureDirections[8] = vec2[8](vec2(1.0, 0.0), vec2(.7071, .7071), vec2(0.0, 1.0),
    vec2(-.7071, .7071), vec2(-1.0, 0.0), vec2(-.7071, -.7071), vec2(0.0, -1.0), vec2(.7071, -.7071));

float support(float radius, float distance) {
    return 1.0 - smoothstep(max(radius - .75, 0.0), radius + .75, distance);
}

void main() {
    ivec2 center = ivec2(gl_FragCoord.xy);
    ivec2 extent = textureSize(farLayer, 0);
    vec4 centerFar = texelFetch(farLayer, center, 0);
    float centerDepth = texelFetch(layerDepth, center, 0).y;
    float nearest = 65504.0;
    vec3 nearSum = vec3(0.0);
    float nearWeight = 0.0;
    float nearCoverage = 0.0;
    int limit = int(ceil(.5 * maxRadius * pixelsPerDisplay.y));
    // 半分辨率逐行检查近层截面，再按覆盖和深度合成。
    for (int dy = -limit; dy <= limit; ++dy) {
        ivec2 p = center + ivec2(0, dy);
        if (p.y < 0 || p.y >= extent.y) continue;
        vec4 color = texelFetch(expandedNear, p, 0);
        if (color.a < 0.0) continue;
        vec4 depth = texelFetch(expandedDepth, p, 0);
        float opacity = support(color.a, 2.0 * abs(float(dy)) / pixelsPerDisplay.y) * depth.z;
        if (opacity <= 0.0) continue;
        if (depth.x + max(.015, .02 * nearest) < nearest) {
            nearSum = vec3(0.0);
            nearWeight = 0.0;
            nearCoverage = 0.0;
        }
        nearest = min(nearest, depth.x);
        if (depth.x <= nearest + max(.015, .02 * nearest)) {
            float weight = opacity / max(depth.y, 1.0);
            nearSum += color.rgb * weight;
            nearWeight += weight;
            nearCoverage = max(nearCoverage, opacity);
        }
    }

    vec3 farSum = vec3(0.0);
    float farWeight = 0.0;
    if (centerFar.a > .5) {
        for (int i = 0; i <= 24; ++i) {
            int ring = (i + 7) / 8;
            vec2 direction = apertureDirections[(i + 7) % 8];
            ivec2 offset = ivec2(round(direction * float(ring) * centerFar.a * pixelsPerDisplay / 6.0));
            ivec2 p = center + offset;
            if (any(lessThan(p, ivec2(0))) || any(greaterThanEqual(p, extent))) continue;
            vec4 color = texelFetch(farLayer, p, 0);
            float z = texelFetch(layerDepth, p, 0).y;
            if (color.a <= .5 || abs(z - centerDepth) > max(.015, .02 * centerDepth)) continue;
            float distance = 2.0 * length(vec2(offset) / pixelsPerDisplay);
            float weight = support(min(centerFar.a, color.a), distance);
            farSum += color.rgb * weight;
            farWeight += weight;
        }
    }
    blurredNear = vec4(nearSum / max(nearWeight, .00001), nearCoverage);
    blurredFar = vec4(farSum / max(farWeight, .00001), farWeight > 0.0 ? centerFar.a : 0.0);
    blurredDepth = vec4(nearest, centerDepth, 0.0, 0.0);
}
