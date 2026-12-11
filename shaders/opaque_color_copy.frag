#version 330 core

layout (location = 0) out vec4 color;
uniform sampler2D opaqueSource;

void main() {
    // 输入和输出共用场景像素网格，逐纹素复制线性 HDR 和 alpha。
    color = texelFetch(opaqueSource, ivec2(gl_FragCoord.xy), 0);
#ifdef ENGINE_OPAQUE_MIP_SOURCE
    // 金字塔只供辐亮度采样。A 记录底级像素数，归约奇数边缘时保留正确权重。
    color.a = 1.0;
#endif
}
