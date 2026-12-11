uniform sampler2D sceneDepth;
uniform sampler2D normalRoughness;
uniform mat4 projection;
uniform mat4 inverseProjection;
uniform mat4 view;
uniform float radius;
uniform float strength;

float fullDepth(ivec2 pixel) {
    return texelFetch(sceneDepth, pixel, 0).r;
}

vec3 viewPosition(ivec2 pixel, float depth, ivec2 extent) {
    vec2 uv = (vec2(pixel) + .5) / vec2(extent);
    vec4 point = inverseProjection * vec4(uv * 2.0 - 1.0, depth * 2.0 - 1.0, 1.0);
    return point.xyz / point.w;
}

vec3 viewNormal(vec2 encoded) {
    vec2 oct = encoded * 2.0 - 1.0;
    vec3 normal = vec3(oct, 1.0 - abs(oct.x) - abs(oct.y));
    if (normal.z < 0.0) {
        vec2 signOct = mix(vec2(-1.0), vec2(1.0), greaterThanEqual(oct, vec2(0.0)));
        normal.xy -= clamp(-normal.z, 0.0, 1.0) * signOct;
    }
    return normalize(mat3(view) * normal);
}

ivec2 guidePixel(ivec2 halfPixel, ivec2 extent) {
    // 半分格选最近表面作为代表，保住面积小于一个半分格的前景。
    ivec2 first = halfPixel * 2;
    ivec2 closest = first;
    float minDepth = fullDepth(closest);
    for (int y = 0; y < 2; ++y) {
        for (int x = 0; x < 2; ++x) {
            ivec2 tap = min(first + ivec2(x, y), extent - 1);
            float depth = fullDepth(tap);
            if (depth >= minDepth) continue;
            minDepth = depth;
            closest = tap;
        }
    }
    return closest;
}

vec3 surfaceTangent(ivec2 pixel, ivec2 axis, vec3 center, ivec2 extent) {
    // 每个轴只取视深更接近中心的一侧，深度阶跃与背景不能定义接收面的切线。
    vec3 tangent = vec3(0.0);
    float closestGap = max(.025, radius * .12 - center.z * .01);
    for (int side = -1; side <= 1; side += 2) {
        ivec2 tap = pixel + side * axis;
        if (any(lessThan(tap, ivec2(0))) || any(greaterThanEqual(tap, extent))) continue;
        float depth = fullDepth(tap);
        if (depth >= 1.0) continue;
        vec3 delta = viewPosition(tap, depth, extent) - center;
        float gap = abs(delta.z);
        if (gap >= closestGap) continue;
        closestGap = gap;
        tangent = delta * float(side);
    }
    return tangent;
}

vec3 geometryNormal(ivec2 pixel, vec3 center, ivec2 extent) {
    vec3 tangentX = surfaceTangent(pixel, ivec2(1, 0), center, extent);
    vec3 tangentY = surfaceTangent(pixel, ivec2(0, 1), center, extent);
    if (dot(tangentX, tangentX) <= 0.0 || dot(tangentY, tangentY) <= 0.0) return vec3(0.0);
    // 用局部几何平面确定接收半球，避免法线贴图将共面的深度样本解释成遮挡。
    vec3 normal = cross(normalize(tangentX), normalize(tangentY));
    if (dot(normal, normal) < 1e-6) return vec3(0.0);
    normal = normalize(normal);
    return dot(normal, -center) < 0.0 ? -normal : normal;
}
