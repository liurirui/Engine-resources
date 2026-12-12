// HG 的入射方向是光的传播方向，出射方向从体素中心指向眼睛。
float fogPhase(float cosine, float anisotropy) {
    float denominator = 1.0 + anisotropy * anisotropy - 2.0 * anisotropy * clamp(cosine, -1.0, 1.0);
    return (1.0 - anisotropy * anisotropy) / (12.5663706 * denominator * sqrt(denominator));
}

vec3 weightedFogLight(vec4 colorIntensity, vec3 weight) {
    vec3 intensity = vec3(colorIntensity.w);
    vec3 lower = min(colorIntensity.rgb, intensity);
    vec3 upper = max(colorIntensity.rgb, intensity);
    bvec3 attenuated = lessThan(weight, vec3(1.0));
    // 先衰减较大因子或放大较小因子，避免中间乘积溢出而丢失可表示的源项。
    precise vec3 weighted = weight * mix(lower, upper, attenuated);
    return weighted * mix(upper, lower, attenuated);
}
