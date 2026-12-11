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

// CPU 的 glm::mat4 按列存放。块内显式指定列主序，覆盖各程序的默认矩阵布局。
layout(std430, column_major, binding = 0) readonly buffer ClusterParameters {
    mat4 viewFromWorld;
    vec4 projectionScaleOffset;
    vec4 depthRange;
    uvec4 viewportTileLightCount;
    uvec4 dimensionsCapacity;
} cluster;

#ifdef ENGINE_CLUSTERED_LIGHTS
layout(std430, binding = 1) readonly buffer ClusterLights { LocalLightData values[]; } clusterLights;
layout(std430, binding = 2) readonly buffer ClusterSpans { uvec2 values[]; } clusterSpans;
layout(std430, binding = 3) readonly buffer ClusterIndices { uint values[]; } clusterIndices;
#endif
