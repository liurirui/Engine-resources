// 历史保存上一帧的源项 S / σt。当前消光直接送入积分，避免运动时滞留雾密度。
layout(local_size_x = 4, local_size_y = 4, local_size_z = 4) in;
layout(rgba16f, binding = 1) readonly uniform image3D currentMedium;
layout(rgba16f, binding = 2) writeonly uniform image3D nextMedium;
#ifdef ENGINE_FOG_REPROJECT
layout(rgba16f, binding = 3) readonly uniform image3D previousMedium;

float historyTileCoordinate(float raster, uint axisPixels, int tiles, uint tileSize) {
    if (tiles == 1) return 0.0;
    float regular = raster / float(tileSize) - .5;
    int penultimate = tiles - 2;
    if (regular <= float(penultimate)) return max(regular, 0.0);
    // 右侧或顶部的尾瓦片可能较窄。使用两块实际中心之间的距离。
    float penultimateCenter = (float(penultimate) + .5) * float(tileSize);
    float tailStart = float(tiles - 1) * float(tileSize);
    float tailCenter = .5 * (tailStart + float(axisPixels));
    return float(penultimate) + clamp((raster - penultimateCenter) / (tailCenter - penultimateCenter), 0.0, 1.0);
}

float historyZCenter(int z, int count, float limit) {
    float start = min(fogSegmentStart(z, count, grid.extinction.z, grid.extinction.w), limit);
    float end = min(fogSliceFar(z + 1, count, grid.extinction.z, grid.extinction.w), limit);
    return .5 * (start + end);
}

float historyLayerCoordinate(float depth, int count, float limit) {
    float logarithmic = log(max(depth, grid.extinction.z) / grid.extinction.z) /
        log(grid.extinction.w / grid.extinction.z);
    int layer = min(int(logarithmic * float(count)), count - 1);
    float center = historyZCenter(layer, count, limit);
    int adjacent = clamp(layer + (depth < center ? -1 : 1), 0, count - 1);
    // 距离球面以外的零长度段没有代表该射线的源项。
    if (fogSegmentStart(adjacent, count, grid.extinction.z, grid.extinction.w) >= limit) return float(layer);
    float neighborCenter = historyZCenter(adjacent, count, limit);
    float delta = neighborCenter - center;
    return float(layer) + (abs(delta) > 1e-6 ? float(adjacent - layer) * clamp((depth - center) / delta, 0.0, 1.0) : 0.0);
}

void addHistoryColumn(ivec2 column, float depth, int slices, float weight, inout vec4 accumulated, inout float totalWeight) {
    if (weight <= 0.0) return;
    vec3 ray = fogRayPerViewDepth(temporal.previousInverseProjection, uvec2(column), grid.raster.xy, grid.raster.z);
    float limit = grid.extinction.w / length(ray);
    // 同一视深可能落在相邻旧射线的雾距之外。这一列不提供历史贡献。
    if (depth >= limit) return;
    float coordinate = historyLayerCoordinate(depth, slices, limit);
    int lower = int(floor(coordinate));
    float fraction = fract(coordinate);
    int upper = fraction > 0.0 ? min(lower + 1, slices - 1) : lower;
    accumulated += weight * mix(imageLoad(previousMedium, ivec3(column, lower)),
        imageLoad(previousMedium, ivec3(column, upper)), fraction);
    totalWeight += weight;
}

vec3 reprojectFog(ivec3 voxel, ivec3 extent, vec4 current) {
    vec2 pixel = fogTileCenter(uvec2(voxel.xy), grid.raster.xy, grid.raster.z);
    vec3 ray = fogRayFromRaster(grid.inverseProjection, pixel, grid.raster.xy);
    float depth = historyZCenter(voxel.z, extent.z, grid.extinction.w / length(ray));
    // 历史搜索以格中心为基准。注入的子格抖动只改变估计的源项。
    vec3 world = (grid.worldFromView * vec4(ray * depth, 1.0)).xyz;
    vec4 oldClip = temporal.previousClipFromWorld * vec4(world, 1.0);
    if (!(oldClip.w > 0.0)) return current.rgb;
    vec2 oldUv = oldClip.xy / oldClip.w * .5 + .5;
    if (any(lessThan(oldUv, vec2(0.0))) || any(greaterThanEqual(oldUv, vec2(1.0)))) return current.rgb;
    float oldDistance = length(world - temporal.previousEyeAndFeedback.xyz);
    if (oldDistance > grid.extinction.w) return current.rgb;
    vec2 oldRaster = oldUv * vec2(grid.raster.xy);
    vec2 coordinate = vec2(historyTileCoordinate(oldRaster.x, grid.raster.x, extent.x, grid.raster.z),
        historyTileCoordinate(oldRaster.y, grid.raster.y, extent.y, grid.raster.z));
    ivec2 lower = ivec2(floor(coordinate));
    ivec2 upper = min(lower + 1, extent.xy - 1);
    vec2 fraction = fract(coordinate);
    vec4 accumulated = vec4(0.0);
    float totalWeight = 0.0;
    addHistoryColumn(lower, oldClip.w, extent.z, (1.0 - fraction.x) * (1.0 - fraction.y), accumulated, totalWeight);
    addHistoryColumn(ivec2(upper.x, lower.y), oldClip.w, extent.z, fraction.x * (1.0 - fraction.y), accumulated, totalWeight);
    addHistoryColumn(ivec2(lower.x, upper.y), oldClip.w, extent.z, (1.0 - fraction.x) * fraction.y, accumulated, totalWeight);
    addHistoryColumn(upper, oldClip.w, extent.z, fraction.x * fraction.y, accumulated, totalWeight);
    if (totalWeight == 0.0) return current.rgb;
    vec4 old = accumulated / totalWeight;
    vec3 sourceChange = abs(current.rgb - old.rgb) / max(max(abs(current.rgb), abs(old.rgb)), vec3(.02));
    float extinctionChange = abs(current.a - old.a) / max(max(current.a, old.a), .01);
    float largestChange = max(max(sourceChange.x, sourceChange.y), sourceChange.z);
    // 源项突变及介质边缘减少历史权重。完全离开光束时立刻采用本帧。
    float agreement = (1.0 - smoothstep(.08, .5, largestChange)) * (1.0 - smoothstep(.05, .3, extinctionChange));
    vec3 filtered = mix(current.rgb, old.rgb, temporal.previousEyeAndFeedback.w * agreement);
    return mix(filtered, current.rgb, equal(current.rgb, vec3(0.0)));
}
#endif

void main() {
    ivec3 voxel = ivec3(gl_GlobalInvocationID);
    ivec3 extent = imageSize(currentMedium);
    if (any(greaterThanEqual(voxel, extent))) return;
    vec4 value = imageLoad(currentMedium, voxel);
#ifdef ENGINE_FOG_REPROJECT
    if (value.a > 0.0 && any(notEqual(value.rgb, vec3(0.0)))) value.rgb = reprojectFog(voxel, extent, value);
#endif
    imageStore(nextMedium, voxel, value);
}
