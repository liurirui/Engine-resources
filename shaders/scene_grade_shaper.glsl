// 映射非负场景线性值。输入网格涵盖 RGBA16F 的有限范围，输出允许超出此范围。
const float gradeMaximum = 65504.0;
const float gradeShaperScale = 4.0;

vec3 gradeEncode(vec3 rgb) {
    // 先取四次方根，把低对比曲线需要的额外节点布置在近黑区。
    vec3 root = sqrt(sqrt(max(rgb, vec3(0.0))));
    return log2(vec3(1.0) + root * gradeShaperScale) / log2(1.0 + sqrt(sqrt(gradeMaximum)) * gradeShaperScale);
}

vec3 gradeDecode(vec3 shaped) {
    vec3 root = (exp2(shaped * log2(1.0 + sqrt(sqrt(gradeMaximum)) * gradeShaperScale)) - vec3(1.0)) / gradeShaperScale;
    vec3 squared = root * root;
    return squared * squared;
}
