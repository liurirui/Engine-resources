// 以局部坐标构造周期为 256 格的三维值噪声，格点哈希与帧号无关。
float densityHash(ivec3 cell) {
    uvec3 bits = uvec3(cell) & 255u;
    uint value = bits.x | (bits.y << 8u) | (bits.z << 16u);
    value ^= value >> 16u;
    value *= 0x7feb352du;
    value ^= value >> 15u;
    value *= 0x846ca68bu;
    value ^= value >> 16u;
    return float(value >> 8u) / 16777216.0;
}

float densityNoise(vec3 p) {
    ivec3 cell = ivec3(floor(p));
    vec3 t = smoothstep(vec3(0.0), vec3(1.0), fract(p));
    vec2 planes;
    for (int i = 0; i < 2; ++i) {
        float a = mix(densityHash(cell + ivec3(0, 0, i)), densityHash(cell + ivec3(1, 0, i)), t.x);
        float b = mix(densityHash(cell + ivec3(0, 1, i)), densityHash(cell + ivec3(1, 1, i)), t.x);
        planes[i] = mix(a, b, t.y);
    }
    return mix(planes[0], planes[1], t.z);
}

// 将射线变到局部空间但不归一化，参数仍是视深，保留非均匀缩放和镜像。
bool clipMedium(bool sphere, vec3 origin, vec3 ray, inout float lo, inout float hi) {
    if (sphere) {
        float speed2 = dot(ray, ray);
        if (!(speed2 > 0.0)) return false;
        float closest = -dot(origin, ray) / speed2;
        vec3 foot = origin + ray * closest;
        float chord2 = 1.0 - dot(foot, foot);
        if (!(chord2 > 0.0)) return false;
        float halfWidth = sqrt(chord2 / speed2);
        lo = max(lo, closest - halfWidth);
        hi = min(hi, closest + halfWidth);
        return hi > lo;
    }
    for (int axis = 0; axis < 3; ++axis) {
        if (ray[axis] == 0.0) {
            if (abs(origin[axis]) > 1.0) return false;
        } else {
            float a = (-1.0 - origin[axis]) / ray[axis];
            float b = (1.0 - origin[axis]) / ray[axis];
            lo = max(lo, min(a, b));
            hi = min(hi, max(a, b));
        }
    }
    return hi > lo;
}

float segmentDensity(LocalMedium entry, vec3 eye, vec3 worldRay, float start, float end) {
    vec3 origin = (entry.localFromWorld * vec4(eye, 1.0)).xyz;
    vec3 ray = mat3(entry.localFromWorld) * worldRay;
    float lo = start;
    float hi = end;
    bool sphere = entry.shapeNoise.x != 0.0;
    if (!clipMedium(sphere, origin, ray, lo, hi)) return 0.0;
    // 完整积分段仍按世界米计算。只在相交区间做求积，再乘覆盖率，薄层跨格时不丢失。
    float coverage = (hi - lo) / (end - start);
    float feather = entry.shapeNoise.w;
    float strength = entry.shapeNoise.y;
    if (feather == 0.0 && strength == 0.0) return coverage;
    float sum = 0.0;
    for (int i = 0; i < 4; ++i) {
        vec3 p = origin + ray * mix(lo, hi, (float(i) + .5) * .25);
        float radius = sphere ? length(p) : max(max(abs(p.x), abs(p.y)), abs(p.z));
        float edge = feather > 0.0 ? smoothstep(0.0, feather, 1.0 - radius) : 1.0;
        float modulation = strength > 0.0 ? densityNoise(p * entry.shapeNoise.z + entry.phaseAmbient.xyz) : 0.0;
        sum += edge * (1.0 - strength * modulation);
    }
    return coverage * sum * .25;
}
