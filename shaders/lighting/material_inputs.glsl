// 在灯光循环前读取材质，基础色与遮罩共用同一次纹理取样。
vec4 sampleBaseColor() {
    vec4 base = vec4(diffuseColor, opacity);
    if (!hasDiffuseMap) return base;
    vec2 uv = materialUV(fs_in.TexCoords, fs_in.TexCoords1, baseColorScaleSet, baseColorOffsetRotation);
    return base * texture(diffuseMap, uv, materialMipBias);
}

vec3 getNormal() {
#ifdef MATERIAL_NORMAL_MAP
    if (hasNormalMap) {
        vec2 uv = materialUV(fs_in.TexCoords, fs_in.TexCoords1, normalScaleSet, normalOffsetRotation);
        vec3 tangentNormal = texture(normalMap, uv, materialMipBias).rgb * 2.0 - 1.0;
        tangentNormal.xy *= normalScale;
        vec3 N = normalize(fs_in.Normal);
        vec3 T = normalize(fs_in.TBN[0] - N * dot(N, fs_in.TBN[0]));
        float signB = dot(cross(N, T), fs_in.TBN[1]) < 0.0 ? -1.0 : 1.0;
        // 导入切线对应 UV0。更换 UV 集或改变坐标方向时从世界位置与实际 UV 导数恢复基。
        if (normalScaleSet.z > 0.5 || normalOffsetRotation.z != 0.0 || any(lessThanEqual(normalScaleSet.xy, vec2(0)))) {
            vec2 dx = dFdx(uv), dy = dFdy(uv);
            float det = dx.x * dy.y - dx.y * dy.x;
            if (det == 0.0) return N;
            vec3 px = dFdx(fs_in.FragPos), py = dFdy(fs_in.FragPos);
            vec3 t = (px * dy.y - py * dx.y) * sign(det);
            vec3 b = (py * dx.x - px * dy.x) * sign(det);
            t -= N * dot(t, N);
            if (!(dot(t, t) > 0.0)) return N;
            T = normalize(t);
            signB = dot(cross(N, T), b) < 0.0 ? -1.0 : 1.0;
        }
        return normalize(mat3(T, cross(N, T) * signB, N) * tangentNormal);
    }
#endif
    return normalize(fs_in.Normal);
}

// 返回顺序为金属度、粗糙度。glTF 合并贴图使用 B、G 通道，独立贴图各取 R。
vec2 sampleMetallicRoughness() {
    vec2 mr = vec2(metallic, roughness);
    if (hasMetallicRoughnessMap) {
        vec2 uv = materialUV(fs_in.TexCoords, fs_in.TexCoords1, metallicRoughnessScaleSet, metallicRoughnessOffsetRotation);
        mr *= texture(metallicRoughnessMap, uv, materialMipBias).bg;
    } else {
        if (hasMetallicMap) {
            vec2 uv = materialUV(fs_in.TexCoords, fs_in.TexCoords1, metallicScaleSet, metallicOffsetRotation);
            mr.x *= texture(metallicMap, uv, materialMipBias).r;
        }
        if (hasRoughnessMap) {
            vec2 uv = materialUV(fs_in.TexCoords, fs_in.TexCoords1, roughnessScaleSet, roughnessOffsetRotation);
            mr.y *= texture(roughnessMap, uv, materialMipBias).r;
        }
    }
    return clamp(mr, vec2(0.0, 0.04), vec2(1.0));
}

float getAmbientOcclusion() {
    if (hasAoMap) {
        return mix(1.0, texture(aoMap, materialUV(fs_in.TexCoords, fs_in.TexCoords1, occlusionScaleSet, occlusionOffsetRotation), materialMipBias).r, occlusionStrength);
    }
    return 1.0;
}

vec3 getEmissiveColor() {
    if (hasEmissiveMap) {
        return texture(emissiveMap, materialUV(fs_in.TexCoords, fs_in.TexCoords1, emissiveScaleSet, emissiveOffsetRotation), materialMipBias).rgb * emissiveColor;
    }
    return emissiveColor;
}

vec3 getF0(vec3 albedo, float metalness) {
    vec3 dielectricF0 = vec3(0.04);

    if (usesSpecularGlossinessWorkflow) {
        dielectricF0 = specularColor;
        if (hasSpecularMap) {
            dielectricF0 *= texture(specularMap, materialUV(fs_in.TexCoords, fs_in.TexCoords1, specularScaleSet, specularOffsetRotation), materialMipBias).rgb;
        }
        dielectricF0 = clamp(dielectricF0, vec3(0.0), vec3(1.0));
    }

    vec3 f0 = mix(dielectricF0, albedo, metalness);
    return mix(mix(f0, vec3(.04), snowLayer), vec3(.02), puddleLayer);
}
