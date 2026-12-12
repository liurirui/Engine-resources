#version 330 core
out vec4 FragColor;

in vec2 TexCoords;

uniform sampler2D screenTexture;
uniform float exposure;
#ifdef ENGINE_AUTO_EXPOSURE
uniform sampler2D exposureState;
#endif

void main()
{
    vec3 hdrColor = max(texture(screenTexture, TexCoords).rgb, vec3(0.0));
    float appliedExposure = max(exposure, .001);
#ifdef ENGINE_AUTO_EXPOSURE
    // 适应阶段在无效测光时也会把实际手动倍率写入 R，A 仅供诊断有效性。
    appliedExposure = texelFetch(exposureState, ivec2(0), 0).r;
#endif
    FragColor = vec4(vec3(1.0) - exp(-hdrColor * appliedExposure), 1.0);
}
