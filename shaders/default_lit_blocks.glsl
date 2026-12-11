// 两个着色阶段共用同一布局。速度变体的逐物数据包含前一帧姿态。
layout(std140, binding = 0) uniform View {
    mat4 view;
    mat4 projection;
    mat4 lightSpaceMatrix;
    vec3 viewPos;
    mat4 directionalCascadeClip[4];
    float directionalCascadeEnd[4];
    float directionalCascadeBlendStart[4];
    float directionalCascadeDepthPerTexel[4];
    int directionalCascadeCount;
    bool visualizeDirectionalCascades;
    int directionalShadowFilterRadius;
    float directionalShadowConstantBias;
    float directionalShadowSlopeBias;
    float directionalShadowDepthPerTexel;
    mat4 localShadowClip[16];
    float localShadowDepthScale[16];
    int localShadowColumns;
};

layout(std140, binding = 2) uniform Draw {
    mat4 model;
    bool receiveShadows;
    bool receiveLocalShadows;
#ifdef ENGINE_RIGID_VELOCITY
    mat4 stableClipFromWorld;
    mat4 previousClipFromLocal;
    bool hasPreviousPose;
#endif
};
