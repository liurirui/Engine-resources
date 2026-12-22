float toonBand(float value, float threshold, float derivativeWidth) {
    float halfWidth = max(max(toonFeather, 0.5 * derivativeWidth), 1e-5);
    return smoothstep(threshold - halfWidth, threshold + halfWidth, value);
}

vec3 sampleToonRamp(float score, float width) {
    // 在纹理中心行积分当前像素覆盖的入射分数。基础层和最近过滤的 ramp 也能平滑带边。
    // 限制到首尾纹素中心，避免重复寻址把两个端点混合。
    int columns = textureSize(toonRamp, 0).x;
    float inset = 0.5 / float(columns);
    if (columns == 1 || width <= 1e-5) {
        float u = mix(inset, 1.0 - inset, clamp(score, 0.0, 1.0));
        return clamp(textureLod(toonRamp, vec2(u, 0.5), 0.0).rgb, 0.0, 1.0);
    }
    const int samples = 12;
    vec3 sum = vec3(0.0);
    for (int i = 0; i < samples; ++i) {
        float offset = (float(i) + 0.5) / float(samples) - 0.5;
        float sampleScore = clamp(score + offset * width, 0.0, 1.0);
        float u = mix(inset, 1.0 - inset, sampleScore);
        sum += clamp(textureLod(toonRamp, vec2(u, 0.5), 0.0).rgb, 0.0, 1.0);
    }
    return sum / float(samples);
}

Lighting evaluateToonLight(Surface surface, vec3 L, vec3 radiance, float visibility,
    LightFootprint footprint, float lightWidth) {
    vec3 N = surface.normal;
    vec3 V = surface.viewDir;
    float facing = dot(N, L);
    float score = toonHalfLambert ? 0.5 * facing + 0.5 : max(facing, 0.0);
    score += footprint.faceBias;
    float bandWidth = lightWidth * (toonHalfLambert ? 0.5 : 1.0) + footprint.faceWidth;
    vec3 bands = hasToonRamp ? sampleToonRamp(score, bandWidth) :
        vec3(toonBand(clamp(score, 0.0, 1.0), toonThreshold, bandWidth));
    vec3 halfVector = V + L;
    float gloss = dot(halfVector, halfVector) > 1e-6 ? max(dot(N, normalize(halfVector)), 0.0) : 0.0;
    float highlight = toonBand(gloss, toonHighlightThreshold, lightWidth) * smoothstep(0.0, 0.04, facing);
    vec3 diffuse = surface.albedo * mix(toonShadowColor, toonLightColor, bands * visibility) * radiance;
    return Lighting(diffuse, toonHighlightColor * (highlight * visibility) * radiance);
}

// 环境漫反射与边缘光每个表面只求一次。
Lighting evaluateToonAmbient(Surface surface, LightFootprint footprint) {
    vec3 N = surface.normal;
    vec3 V = surface.viewDir;
    vec3 ambient = hasIBL ? texture(irradianceMap, N).rgb * ambientColor : ambientColor;
    float rimScore = 1.0 - clamp(dot(N, V), 0.0, 1.0);
    float rimWidth = dot(footprint.normal, abs(V)) + footprint.position / max(length(viewPos - fs_in.FragPos), 0.001);
    return Lighting(ambient * surface.albedo, toonRimColor * toonBand(rimScore, toonRimThreshold, rimWidth));
}
