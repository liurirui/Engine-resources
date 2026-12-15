#version 330 core
in vec2 TexCoords;
out vec4 FragColor;

uniform sampler2D sceneTexture;
uniform sampler2D sceneDepth;
uniform sampler2D velocityTexture;
uniform sampler2D validityTexture;
uniform vec2 projectionZ;
uniform vec2 transparentMinUV;
uniform vec2 transparentMaxUV;
uniform float shutterOverFrameTime;
uniform float maxRadiusPx;
uniform vec2 pixelsPerDisplay;
uniform int samplePairs;

vec2 pixelUV(ivec2 pixel, vec2 extent) {
    return (vec2(pixel) + 0.5) / extent;
}

bool canSample(ivec2 pixel, ivec2 size) {
    if (any(lessThan(pixel, ivec2(0))) || any(greaterThanEqual(pixel, size))) return false;
    vec2 uv = pixelUV(pixel, vec2(size));
    bool transparent = all(greaterThanEqual(uv, transparentMinUV)) && all(lessThanEqual(uv, transparentMaxUV));
    return !transparent;
}

float viewDepth(float depth) {
    return projectionZ.y / (2.0 * depth - 1.0 + projectionZ.x);
}

vec2 shutterRadius(ivec2 pixel, vec2 extent) {
    // 稳定 UV 位移是本帧相对前帧的位移，中心快门的单侧长度为全轨迹的一半。
    vec2 radius = texelFetch(velocityTexture, pixel, 0).xy * extent * (0.5 * shutterOverFrameTime);
    return radius * min(1.0, maxRadiusPx / max(length(radius / pixelsPerDisplay), 0.0001));
}

float trajectoryCoverage(vec2 offset, vec2 radius) {
    float time = clamp(dot(-offset, radius) / max(dot(radius, radius), 0.0001), -1.0, 1.0);
    return 1.0 - smoothstep(0.5, 1.5, length(offset + radius * time));
}

vec2 nearestSweepingForeground(ivec2 center, ivec2 size, float centerZ, float depthTolerance) {
    vec2 offset = vec2(0.0);
    float closestZ = centerZ - depthTolerance;
    float bestCoverage = 0.0;
    // 静止表面只查近邻，要求近层的运动确实扫过中心。远层无法向近层借速度。
    for (int y = -1; y <= 1; ++y) {
        for (int x = -1; x <= 1; ++x) {
            ivec2 pixel = center + ivec2(x,y);
            vec2 candidate = vec2(x,y);
            float distanceSquared = dot(candidate / pixelsPerDisplay, candidate / pixelsPerDisplay);
            if (distanceSquared == 0.0 || distanceSquared > maxRadiusPx * maxRadiusPx || !canSample(pixel, size)) continue;
            float depth = texelFetch(sceneDepth, pixel, 0).r;
            if (depth >= 1.0 || texelFetch(validityTexture, pixel, 0).r < 0.5) continue;
            float z = viewDepth(depth);
            if (z > closestZ) continue;
            vec2 radius = shutterRadius(pixel, vec2(size));
            float coverage = trajectoryCoverage(candidate, radius);
            if (length(radius) >= 0.5 && coverage > 0.0 && (z < closestZ || coverage > bestCoverage)) {
                closestZ = z;
                bestCoverage = coverage;
                offset = candidate;
            }
        }
    }
    return offset;
}

void main() {
    ivec2 size = textureSize(sceneTexture, 0);
    vec2 extent = vec2(size);
    ivec2 center = clamp(ivec2(TexCoords * extent), ivec2(0), size - 1);
    vec4 current = texelFetch(sceneTexture, center, 0);
    FragColor = current;

    float centerDepth = texelFetch(sceneDepth, center, 0).r;
    bool centerIsBackground = centerDepth >= 1.0;
    if (!canSample(center, size) || (!centerIsBackground && texelFetch(validityTexture, center, 0).r < 0.5)) return;
    float centerZ = viewDepth(centerDepth);
    float depthTolerance = 0.01 + 0.02 * centerZ;

    vec2 centerRadius = centerIsBackground ? vec2(0.0) : shutterRadius(center, extent);
    vec3 sum = current.rgb;
    float weightSum = 1.0;
    vec2 seed = vec2(0.0);
    int availablePairs = samplePairs;
    if (length(centerRadius) < 0.5) {
        seed = nearestSweepingForeground(center, size, centerZ, depthTolerance);
        if (seed == vec2(0.0)) return;
        ivec2 seedPixel = center + ivec2(seed);
        centerRadius = shutterRadius(seedPixel, extent);
        float weight = trajectoryCoverage(seed, centerRadius);
        sum += weight * texelFetch(sceneTexture, seedPixel, 0).rgb;
        weightSum += weight;
        // 种子可能偏离采样轴。为它预留一整对的预算，端点采样仍然成对。
        --availablePairs;
    }

    // 短轨迹只取能落在不同纹素上的点，避免重复加权。
    int pairs = min(availablePairs, max(1, int(round(max(abs(centerRadius.x), abs(centerRadius.y))))));
    for (int tap = -pairs; tap <= pairs; ++tap) {
        if (tap == 0) continue;
        vec2 offset = round(centerRadius * (float(tap) / float(pairs)));
        float distanceSquared = dot(offset / pixelsPerDisplay, offset / pixelsPerDisplay);
        // 取整后的纹素中心也必须在用户给出的像素半径内。
        if (distanceSquared == 0.0 || distanceSquared > maxRadiusPx * maxRadiusPx || offset == seed) continue;
        ivec2 neighbor = center + ivec2(offset);
        if (!canSample(neighbor, size)) continue;

        float depth = texelFetch(sceneDepth, neighbor, 0).r;
        if (depth >= 1.0 || texelFetch(validityTexture, neighbor, 0).r < 0.5) continue;
        // 近层按轨迹覆盖，较远的表面在视深过渡带外不参与混合。
        float depthWeight = 1.0 - smoothstep(depthTolerance * 0.5, depthTolerance, viewDepth(depth) - centerZ);
        if (depthWeight <= 0.0) continue;

        vec2 radius = shutterRadius(neighbor, extent);
        float weight = depthWeight * trajectoryCoverage(offset, radius);
        sum += weight * texelFetch(sceneTexture, neighbor, 0).rgb;
        weightSum += weight;
    }
    FragColor = vec4(sum / weightSum, current.a);
}
