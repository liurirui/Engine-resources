#version 420 core
uniform sampler2D nearLayer;
uniform sampler2D layerDepth;
uniform float maxRadius;
uniform vec2 pixelsPerDisplay;
layout(location = 0) out vec4 expandedNear;
layout(location = 1) out vec4 expandedDepth;

float horizontalSupport(float radius, float distance) {
    if (radius <= .5 || distance > radius + .75) return 0.0;
    return 1.0 - smoothstep(max(radius - .75, 0.0), radius + .75, distance);
}

void main() {
    ivec2 center = ivec2(gl_FragCoord.xy);
    ivec2 extent = textureSize(nearLayer, 0);
    int limit = int(ceil(.5 * maxRadius * pixelsPerDisplay.x));
    float remainingRadius = -1.0;
    float z = 65504.0;
    float radius = 0.0;
    float coverage = 0.0;
    // 横向检查每个半分辨率像素，保留覆盖当前列最宽的弥散圆截面。
    // 下一阶段用该截面剩余的纵向半径收集，圆心之间不需要预设采样环。
    for (int dx = -limit; dx <= limit; ++dx) {
        ivec2 p = center + ivec2(dx, 0);
        if (p.x < 0 || p.x >= extent.x) continue;
        vec4 sampleNear = texelFetch(nearLayer, p, 0);
        float distance = 2.0 * abs(float(dx)) / pixelsPerDisplay.x;
        float footprint = horizontalSupport(sampleNear.a, distance);
        if (footprint <= 0.0) continue;
        vec4 depth = texelFetch(layerDepth, p, 0);
        float candidate = sqrt(max(sampleNear.a * sampleNear.a - distance * distance, 0.0));
        float opacity = depth.z * footprint;
        if (opacity <= 0.0) continue;
        if (candidate > remainingRadius || (candidate == remainingRadius && depth.x < z)) {
            remainingRadius = candidate;
            z = depth.x;
            radius = sampleNear.a;
            coverage = opacity;
        }
    }
    vec3 colorSum = vec3(0.0);
    float weightSum = 0.0;
    if (remainingRadius >= 0.0) {
        // 截面只确定纵向覆盖。颜色在截面所属的等深范围内沿横向累积，
        // 使同一平面上的细节在两个方向都被离焦。
        float tolerance = max(.015, .02 * z);
        for (int dx = -limit; dx <= limit; ++dx) {
            ivec2 p = center + ivec2(dx, 0);
            if (p.x < 0 || p.x >= extent.x) continue;
            vec4 sampleNear = texelFetch(nearLayer, p, 0);
            float footprint = horizontalSupport(sampleNear.a, 2.0 * abs(float(dx)) / pixelsPerDisplay.x);
            if (footprint <= 0.0) continue;
            vec4 depth = texelFetch(layerDepth, p, 0);
            if (abs(depth.x - z) > tolerance) continue;
            float weight = footprint * depth.z / max(sampleNear.a, 1.0);
            colorSum += sampleNear.rgb * weight;
            weightSum += weight;
        }
    }
    expandedNear = vec4(colorSum / max(weightSum, .00001), remainingRadius);
    expandedDepth = vec4(z, radius, coverage, 0.0);
}
