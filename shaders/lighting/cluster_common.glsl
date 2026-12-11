// 与 Renderer 的 LocalLightData 共享 std430 布局，位置与方向使用世界坐标。
struct LocalLightData {
    vec4 positionRange;
    vec4 colorIntensity;
    vec4 directionOuterCos;
    vec4 attenuationInnerCos;
    int kind;
    int castShadows;
    int firstShadowTile;
    float outerHalfAngleDegrees;
};

layout(std430, binding = 0) readonly buffer ClusterParameters {
    mat4 viewFromWorld;
    vec4 projectionScaleOffset;
    vec4 depthRange;
    uvec4 viewportTileLightCount;
    uvec4 dimensionsCapacity;
} cluster;

uint totalClusters() {
    return cluster.dimensionsCapacity.x * cluster.dimensionsCapacity.y * cluster.dimensionsCapacity.z;
}

struct ClusterBounds { vec3 minimum; vec3 maximum; };

ClusterBounds clusterBounds(uint index) {
    uvec3 dimensions = cluster.dimensionsCapacity.xyz;
    uint column = index % dimensions.x;
    uint rowAndSlice = index / dimensions.x;
    uvec2 tile = uvec2(column, rowAndSlice % dimensions.y);
    uint slice = rowAndSlice / dimensions.y;
    uvec2 extent = cluster.viewportTileLightCount.xy;
    uint tileSize = cluster.viewportTileLightCount.z;
    vec2 lowerNdc = vec2(tile * tileSize) / vec2(extent) * 2.0 - 1.0;
    vec2 upperNdc = vec2(min((tile + 1u) * tileSize, extent)) / vec2(extent) * 2.0 - 1.0;
    vec2 logDepth = cluster.depthRange.w + vec2(slice, slice + 1u) * cluster.depthRange.z / float(dimensions.z);
    vec2 zDepth = clamp(exp(logDepth), cluster.depthRange.x, cluster.depthRange.y);
    if (slice == 0u) zDepth.x = cluster.depthRange.x;
    if (slice + 1u == dimensions.z) zDepth.y = cluster.depthRange.y;
    // 正深度是 -viewZ。由当前投影比例和偏移求屏幕瓦片两侧的视空间射线。
    vec2 lowerRay = (lowerNdc + cluster.projectionScaleOffset.zw) / cluster.projectionScaleOffset.xy;
    vec2 upperRay = (upperNdc + cluster.projectionScaleOffset.zw) / cluster.projectionScaleOffset.xy;
    return ClusterBounds(vec3(min(lowerRay * zDepth.x, lowerRay * zDepth.y), -zDepth.y),
        vec3(max(upperRay * zDepth.x, upperRay * zDepth.y), -zDepth.x));
}

bool intersectsCluster(ClusterBounds bounds, LocalLightData light) {
    if (light.colorIntensity.w <= 0.0 || light.positionRange.w <= 0.0) return false;
    vec3 center = (cluster.viewFromWorld * vec4(light.positionRange.xyz, 1.0)).xyz;
    float range = light.positionRange.w;
    vec3 toBox = center - clamp(center, bounds.minimum, bounds.maximum);
    if (!isinf(range) && dot(toBox, toBox) > range * range) return false;
    if (light.kind == 0) return true;
    // 带范围的聚光灯先用球与盒筛选，再用簇包围球排除锥外。着色阶段仍按真实锥角计算。
    vec3 axis = mat3(cluster.viewFromWorld) * light.directionOuterCos.xyz;
    vec3 toCluster = (bounds.minimum + bounds.maximum) * 0.5 - center;
    float radius = length((bounds.maximum - bounds.minimum) * 0.5);
    float axial = dot(axis, toCluster);
    if (axial < -radius) return false;
    float cosine = light.directionOuterCos.w;
    float sine = sqrt(max(1.0 - cosine * cosine, 0.0));
    return length(toCluster - axis * axial) * cosine - axial * sine <= radius;
}
