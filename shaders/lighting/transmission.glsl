bool validTransmissionSample(vec4 value, float exitDepth) {
    return value.a == 0.0 || value.a >= exitDepth;
}

vec3 transmissionRadiance(vec4 source, ivec2 pixel, float exitDepth) {
#ifdef ENGINE_TRANSPARENT_GLASS_FOG
    // 不透明快照保持原辐亮度。每个折射样本只加入从玻璃出口到背景的那段雾。
    vec4 fog = fogBehindRefraction(pixel, exitDepth, source.a);
    // 先用有限厚度衰减 HDR 样本，再乘剩余段的透射，避免透射单独下溢而丢失直达光。
    precise vec3 transmitted = source.rgb * exp(-min(fog.a, 80.0));
    if (fog.a > 80.0) {
        transmitted *= exp(-min(fog.a - 80.0, 80.0));
        transmitted *= exp(-max(fog.a - 160.0, 0.0));
    }
    return fog.rgb + transmitted;
#else
    return source.rgb;
#endif
}

vec3 sampleTransmissionBackground(vec2 uv, float exitDepth, float depthTolerance) {
    ivec2 extent = textureSize(engineScreenSpaceInput, 0);
    float cutoff = exitDepth - depthTolerance;
    if (all(greaterThanEqual(uv, vec2(0.0))) && all(lessThan(uv, vec2(1.0)))) {
        vec2 texel = uv * vec2(extent) - .5;
        ivec2 lower = ivec2(floor(texel));
        vec2 blend = fract(texel);
        vec3 total = vec3(0.0);
        float totalWeight = 0.0;
        for (int y = 0; y < 2; ++y) {
            for (int x = 0; x < 2; ++x) {
                float weight = (x == 0 ? 1.0 - blend.x : blend.x) * (y == 0 ? 1.0 - blend.y : blend.y);
                if (weight == 0.0) continue;
                ivec2 pixel = clamp(lower + ivec2(x, y), ivec2(0), extent - 1);
                vec4 sampleData = texelFetch(engineScreenSpaceInput, pixel, 0);
                // 折射偏移跨过轮廓时跳过出口前的不透明表面，剩余样本重新归一。
                if (!validTransmissionSample(sampleData, cutoff)) continue;
                total += transmissionRadiance(sampleData, pixel, exitDepth) * weight;
                totalWeight += weight;
            }
        }
        if (totalWeight > 0.0) return total / totalWeight;
    }
    ivec2 centerPixel = ivec2(gl_FragCoord.xy);
    vec4 center = texelFetch(engineScreenSpaceInput, centerPixel, 0);
    return validTransmissionSample(center, cutoff) ? transmissionRadiance(center, centerPixel, exitDepth) : vec3(0.0);
}

vec3 applyTransmission(vec3 diffuseLighting, vec3 N, vec3 V, float metalness) {
    vec3 inside = refract(-V, N, 1.0 / transmissionIor);
    float cosineInside = -dot(inside, N);
    if (!(cosineInside > 0.0)) return diffuseLighting;
    // 以平行界面近似玻璃，世界单位法向厚度换算为介质中的行进距离。
    float thickness = min(transmissionThickness, 1000.0);
#if defined(MATERIAL_LAKE) && defined(MATERIAL_OUTDOOR_IBL)
    // 岸边按水底深度缩短光程，深水和屏外背景以材质厚度为上限。
    thickness = min(thickness, lakeDepth(thickness));
#endif
    float path = thickness / max(cosineInside, .05);
    vec4 surfaceView = view * vec4(fs_in.FragPos, 1.0);
    vec4 exitView = surfaceView + view * vec4(inside * path, 0.0);
    float exitDepth = max(-surfaceView.z, -exitView.z);
    float depthTolerance = max(.002, exitDepth * .001);
    vec4 exitClip = projection * exitView;
    bool projected = exitClip.w > 0.0 && !isinf(exitClip.w);
    vec2 uv = projected ? exitClip.xy / exitClip.w * .5 + .5 : vec2(-1.0);
    float backgroundWeight = 1.0;
#ifdef MATERIAL_LAKE
    // 屏外缺失的湖底用局部水色近似。保留吸收光程，不能直接切到未折射的岸线。
    backgroundWeight = lakeRefractionWeight(uv, vec2(textureSize(engineScreenSpaceInput, 0)));
#endif
    vec3 background = diffuseLighting;
    if (backgroundWeight > 0.0) {
        vec3 sampleColor = sampleTransmissionBackground(uv, exitDepth, depthTolerance);
        background = mix(diffuseLighting, sampleColor, backgroundWeight);
    }
    vec3 transmitted = background * exp(-transmissionAbsorption * path);
    float iorRatio = (transmissionIor - 1.0) / (transmissionIor + 1.0);
    float fresnel = transmissionIor > 1.0 ? FresnelSchlick(max(dot(N, V), 0.0), vec3(iorRatio * iorRatio)).r : 0.0;
    // 反射份额已由原镜面 BRDF 加权。透射只替换漫反射，出射光另乘界面透射率。
    float transmittedFraction = transmission * (1.0 - metalness);
    return mix(diffuseLighting, transmitted * (1.0 - fresnel), transmittedFraction);
}
