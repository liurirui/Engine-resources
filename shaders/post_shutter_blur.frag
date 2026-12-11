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
uniform int samplePairs;

bool insideTransparentBounds(vec2 uv) {
    return all(greaterThanEqual(uv, transparentMinUV)) && all(lessThanEqual(uv, transparentMaxUV));
}

float viewDepth(float depth) {
    return projectionZ.y / (2.0 * depth - 1.0 + projectionZ.x);
}

vec2 shutterRadius(ivec2 pixel, vec2 extent) {
    // 速度为本帧相对前帧的 UV 位移。中心快门的单侧长度为全轨迹的一半。
    vec2 radius = texelFetch(velocityTexture, pixel, 0).xy * extent * (0.5 * shutterOverFrameTime);
    return radius * min(1.0, maxRadiusPx / max(length(radius), 0.0001));
}

void main() {
    ivec2 size = textureSize(sceneTexture, 0);
    vec2 extent = vec2(size);
    ivec2 center = clamp(ivec2(TexCoords * extent), ivec2(0), size - 1);
    vec4 current = texelFetch(sceneTexture, center, 0);
    FragColor = current;

    float centerDepth = texelFetch(sceneDepth, center, 0).r;
    if (centerDepth >= 1.0 || texelFetch(validityTexture, center, 0).r < 0.5 ||
        insideTransparentBounds((vec2(center) + 0.5) / extent)) return;

    vec2 centerRadius = shutterRadius(center, extent);
    if (length(centerRadius) < 0.5) return;

    float centerZ = viewDepth(centerDepth);
    // 视深差在窄过渡带内衰减，拒绝遮挡两侧无关的色样本。
    float depthTolerance = 0.01 + 0.02 * centerZ;
    vec3 sum = current.rgb;
    float weightSum = 1.0;
    // 短轨迹只取能落在不同纹素上的点，避免重复加权。
    int pairs = min(samplePairs, max(1, int(round(max(abs(centerRadius.x), abs(centerRadius.y))))));
    for (int tap = -pairs; tap <= pairs; ++tap) {
        if (tap == 0) continue;
        vec2 offset = round(centerRadius * (float(tap) / float(pairs)));
        float distanceSquared = dot(offset, offset);
        // 取整后的纹素中心也必须在用户给出的像素半径内。
        if (distanceSquared == 0.0 || distanceSquared > maxRadiusPx * maxRadiusPx) continue;
        ivec2 neighbor = center + ivec2(offset);
        if (any(lessThan(neighbor, ivec2(0))) || any(greaterThanEqual(neighbor, size)) ||
            insideTransparentBounds((vec2(neighbor) + 0.5) / extent)) continue;

        float depth = texelFetch(sceneDepth, neighbor, 0).r;
        if (depth >= 1.0 || texelFetch(validityTexture, neighbor, 0).r < 0.5) continue;
        float depthWeight = 1.0 - smoothstep(depthTolerance * 0.5, depthTolerance, abs(viewDepth(depth) - centerZ));
        if (depthWeight <= 0.0) continue;

        vec2 radius = shutterRadius(neighbor, extent);
        vec2 toCenter = -offset;
        float trajectoryTime = clamp(dot(toCenter, radius) / max(dot(radius, radius), 0.0001), -1.0, 1.0);
        // 邻点的轨迹必须覆盖中心附近，避免静止远景或交叉方向的物体渗入。
        float coverage = 1.0 - smoothstep(0.5, 1.5, length(toCenter - radius * trajectoryTime));
        float weight = depthWeight * coverage;
        sum += weight * texelFetch(sceneTexture, neighbor, 0).rgb;
        weightSum += weight;
    }
    FragColor = vec4(sum / weightSum, current.a);
}
