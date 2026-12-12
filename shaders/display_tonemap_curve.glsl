uniform float exposure;
uniform bool useFilmicCurve;
uniform float filmicWhitePoint;
#ifdef ENGINE_AUTO_EXPOSURE
uniform sampler2D exposureState;
#endif

// Hable 的有理拟合，输入和输出均为线性 RGB。白点归一化在调用方完成。
vec3 filmicFit(vec3 linear) {
    const float shoulder = .15;
    const float linearStrength = .5;
    const float linearAngle = .1;
    const float toe = .2;
    const float toeNumerator = .02;
    const float toeDenominator = .3;
    vec3 numerator = linear * (shoulder * linear + linearAngle * linearStrength) + toe * toeNumerator;
    vec3 denominator = linear * (shoulder * linear + linearStrength) + toe * toeDenominator;
    return numerator / denominator - toeNumerator / toeDenominator;
}

vec4 toneMapDisplay(vec3 hdrColor) {
    float appliedExposure = max(exposure, .001);
#ifdef ENGINE_AUTO_EXPOSURE
    // 适应阶段在无效测光时也会把实际手动倍率写入 R，A 仅供诊断有效性。
    appliedExposure = texelFetch(exposureState, ivec2(0), 0).r;
#endif
    vec3 exposed = hdrColor * appliedExposure;
    if (useFilmicCurve) {
        vec3 white = vec3(filmicWhitePoint);
        // 超白直接映射到白，提前限制输入也保护很大的线性 HDR 值。
        vec3 displayLinear = filmicFit(min(exposed, white)) / filmicFit(white);
        return vec4(clamp(displayLinear, 0.0, 1.0), 1.0);
    } else {
        return vec4(vec3(1.0) - exp(-exposed), 1.0);
    }
}
