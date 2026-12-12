// 生产端与查询端共享簇展平顺序及正视深的对数切分。深度范围使用米。
uvec3 clusterCellFromIndex(uint index, uvec3 dimensions) {
    uint rowAndSlice = index / dimensions.x;
    return uvec3(index % dimensions.x, rowAndSlice % dimensions.y, rowAndSlice / dimensions.y);
}

uint clusterIndexFromCell(uvec3 cell, uvec3 dimensions) {
    return (cell.z * dimensions.y + cell.y) * dimensions.x + cell.x;
}

float clusterDepthBoundary(uint edge, uint sliceCount, vec4 depthRange) {
    if (edge == 0u) return depthRange.x;
    if (edge == sliceCount) return depthRange.y;
    return clamp(exp(depthRange.w + float(edge) * depthRange.z / float(sliceCount)), depthRange.x, depthRange.y);
}

uint clusterDepthSlice(float depth, uint sliceCount, vec4 depthRange) {
    float logFraction = (log(clamp(depth, depthRange.x, depthRange.y)) - depthRange.w) / depthRange.z;
    return min(uint(max(logFraction, 0.0) * float(sliceCount)), sliceCount - 1u);
}
