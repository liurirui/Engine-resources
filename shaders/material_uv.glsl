// 两个 vec3 依次保存缩放和坐标集、偏移和弧度。变换顺序与 MaterialUV 一致。
vec2 materialUV(vec2 uv0, vec2 uv1, vec3 scaleSet, vec3 offsetRotation) {
    // 老网格可能没有 UV0。常量采样直接使用偏移，不读取未提供的属性。
    if (all(equal(scaleSet.xy, vec2(0.0)))) return offsetRotation.xy;
    vec2 p = (scaleSet.z > 0.5 ? uv1 : uv0) * scaleSet.xy;
    float a = offsetRotation.z;
    if (a != 0.0) {
        float c = cos(a);
        float s = sin(a);
        p = mat2(c, s, -s, c) * p;
    }
    return p + offsetRotation.xy;
}
