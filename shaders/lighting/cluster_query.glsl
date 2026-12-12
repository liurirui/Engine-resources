#include "cluster_address.glsl"

// 场景颜色和体积都在引擎左下原点的像素网格中查同一份正视深灯表。
uvec2 clusterLightSpan(vec2 pixel, float viewDepth) {
    uvec3 dimensions = cluster.dimensionsCapacity.xyz;
    uvec2 tile = min(uvec2(pixel) / cluster.viewportTileLightCount.z, dimensions.xy - 1u);
    uint slice = clusterDepthSlice(viewDepth, dimensions.z, cluster.depthRange);
    return clusterSpans.values[clusterIndexFromCell(uvec3(tile, slice), dimensions)];
}
