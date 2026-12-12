// 体积注入保留自身的网格和介质槽位，读取同一份簇布局的独立绑定。
#ifdef ENGINE_FOG_CLUSTERED
#define ENGINE_CLUSTER_PARAMETERS_BINDING 7
#define ENGINE_CLUSTER_LIGHTS_BINDING 8
#define ENGINE_CLUSTER_SPANS_BINDING 9
#define ENGINE_CLUSTER_INDICES_BINDING 10
#else
#define ENGINE_CLUSTER_PARAMETERS_BINDING 0
#define ENGINE_CLUSTER_LIGHTS_BINDING 1
#define ENGINE_CLUSTER_SPANS_BINDING 2
#define ENGINE_CLUSTER_INDICES_BINDING 3
#endif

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
layout(std430, column_major, binding = ENGINE_CLUSTER_PARAMETERS_BINDING) readonly buffer ClusterParameters {
    mat4 viewFromWorld;
    vec4 projectionScaleOffset;
    vec4 depthRange;
    uvec4 viewportTileLightCount;
    uvec4 dimensionsCapacity;
} cluster;

#if defined(ENGINE_CLUSTERED_LIGHTS) || defined(ENGINE_FOG_CLUSTERED)
layout(std430, binding = ENGINE_CLUSTER_LIGHTS_BINDING) readonly buffer ClusterLights { LocalLightData values[]; } clusterLights;
layout(std430, binding = ENGINE_CLUSTER_SPANS_BINDING) readonly buffer ClusterSpans { uvec2 values[]; } clusterSpans;
layout(std430, binding = ENGINE_CLUSTER_INDICES_BINDING) readonly buffer ClusterIndices { uint values[]; } clusterIndices;
#endif
#undef ENGINE_CLUSTER_PARAMETERS_BINDING
#undef ENGINE_CLUSTER_LIGHTS_BINDING
#undef ENGINE_CLUSTER_SPANS_BINDING
#undef ENGINE_CLUSTER_INDICES_BINDING
