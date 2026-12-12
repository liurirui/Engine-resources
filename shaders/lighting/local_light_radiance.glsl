float localDistanceAttenuation(float distance, float range, vec3 coefficients) {
    float attenuationDenom = max(coefficients.x + coefficients.y * distance + coefficients.z * distance * distance, 0.001);
    float fade = clamp(1.0 - pow(distance / range, 4.0), 0.0, 1.0);
    return fade * fade / attenuationDenom;
}

float localConeAttenuation(float cosine, float outerCosine, float innerCosine) {
    if (cosine < outerCosine) return 0.0;
    return innerCosine > outerCosine ? smoothstep(outerCosine, innerCosine, cosine) : 1.0;
}
