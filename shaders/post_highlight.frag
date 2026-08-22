#version 330 core
layout (location = 0) out vec4 FragColor;

in vec2 TexCoords;

uniform sampler2D sceneBloomMask;

void main()
{
    // 泛光来源由主场景显式写入 Mask，颜色不再经过 Rec.709 亮度阈值判断。
    FragColor = vec4(texture(sceneBloomMask, TexCoords).rgb, 1.0);
}
