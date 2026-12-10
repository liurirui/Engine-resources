#version 330 core
layout (location = 0) out vec4 FragColor;

in vec2 TexCoords;

uniform sampler2D sceneBloomMask;

void main()
{
    // 主场景把泛光来源写入遮罩，提取时直接读取遮罩中的颜色。
    FragColor = vec4(texture(sceneBloomMask, TexCoords).rgb, 1.0);
}
