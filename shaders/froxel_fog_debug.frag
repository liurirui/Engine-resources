#version 420 core

layout(location = 0) out vec4 color;
uniform sampler3D volumeTexture;
uniform int depthSlice;
uniform int mode;

void main() {
    vec4 sampleValue = texelFetch(volumeTexture, ivec3(ivec2(gl_FragCoord.xy), depthSlice), 0);
    // 消光和辐亮度采用单调显示压缩，透射率已经在线性 [0, 1] 域内。
    if (mode == 1) color = vec4(vec3(sampleValue.a / (1.0 + sampleValue.a)), 1.0);
    else if (mode == 4) color = vec4(vec3(clamp(sampleValue.a, 0.0, 1.0)), 1.0);
    else color = vec4(vec3(1.0) - exp(-max(sampleValue.rgb, vec3(0.0))), 1.0);
}
