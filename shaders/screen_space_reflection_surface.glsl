uniform sampler2D sceneDepthHierarchy;
uniform sampler2D normalRoughness;
uniform mat4 inverseProjection;
uniform mat4 view;
uniform float roughnessLimit;

vec3 reflectionViewPosition(vec2 pixel, float depth, ivec2 extent) {
    vec2 ndc = pixel / vec2(extent) * 2.0 - 1.0;
    vec4 ray = inverseProjection * vec4(ndc, -1.0, 1.0);
    return ray.xyz * (depth / -ray.z);
}

vec3 reflectionViewNormal(vec2 encoded) {
    vec2 oct = encoded * 2.0 - 1.0;
    vec3 decoded = vec3(oct, 1.0 - abs(oct.x) - abs(oct.y));
    if (decoded.z < 0.0) decoded.xy += decoded.z * mix(vec2(-1.0), vec2(1.0), greaterThanEqual(oct, vec2(0.0)));
    return normalize(mat3(view) * decoded);
}

// 追踪和统计共用候选判定。坐标为场景纹素中心，输出向量在视空间中。
bool reflectionSurface(vec2 pixel, ivec2 extent, out vec3 point, out vec3 normal, out vec3 incident, out float roughness) {
    ivec2 texel = ivec2(pixel);
    vec4 surface = texelFetch(normalRoughness, texel, 0);
    float depth = texelFetch(sceneDepthHierarchy, texel, 0).r;
    roughness = surface.b;
    if (surface.a < .5 || depth <= 0.0 || roughness >= roughnessLimit) return false;

    point = reflectionViewPosition(pixel, depth, extent);
    incident = normalize(point);
    normal = reflectionViewNormal(surface.rg);
    return dot(normal, -incident) > 0.0;
}
