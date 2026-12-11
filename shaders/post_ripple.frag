#version 330 core
layout (location = 0) out vec4 FragColor;

in vec2 TexCoords;

uniform sampler2D sceneTexture; // 输入的场景颜色纹理
uniform vec2 rippleCenter;      // 波纹中心的屏幕 UV 坐标
uniform float time;             // 动画时间，单位为秒
uniform float waveAmplitude;    // 径向向量的无量纲缩放振幅
uniform float waveFrequency;    // 空间角频率，单位为弧度/UV 距离单位
uniform float waveSpeed;        // 时间角频率，单位为弧度/秒
uniform int pixelRipple;
uniform vec2 sceneExtent;
uniform float amplitudePx;
uniform float wavelengthPx;
uniform float radiusPx;
uniform float frontPx;
uniform float phasePx;

vec2 displacedPixelUV(vec2 uv) {
    vec2 extent = sceneExtent;
    vec2 offsetPx = (uv - rippleCenter) * extent;
    float distancePx = length(offsetPx);
    if (amplitudePx == 0.0 || distancePx >= radiusPx || distancePx > frontPx) return uv;
    float phase = 6.2831853 * ((distancePx - phasePx) / wavelengthPx);
    float displacement = amplitudePx * (1.0 - distancePx / radiusPx) * sin(phase);
    vec2 direction = offsetPx / max(distancePx, 1.0);
    return clamp(uv + direction * displacement / extent, vec2(0.0), vec2(1.0));
}

void main() {
    if (pixelRipple != 0) {
        FragColor = texture(sceneTexture, displacedPixelUV(TexCoords));
        return;
    }
    // 计算当前片元与波纹中心的距离。
    vec2 uv = TexCoords - rippleCenter;
    float dist = length(uv);
    // 等相位波峰的径向速度为 waveSpeed / waveFrequency；分母 dist + 1 衰减标量 ripple 的振幅。
    float ripple = sin(dist * waveFrequency - time * waveSpeed) * waveAmplitude / (dist + 1.0);
    // 径向向量 uv 的长度为 dist，钳制前的 UV 位移振幅为 abs(waveAmplitude) * dist / (1 + dist)。
    vec2 rippleTexCoords = TexCoords + uv * ripple;
    rippleTexCoords = clamp(rippleTexCoords, vec2(0.0), vec2(1.0));
    vec4 sceneColor = texture(sceneTexture, rippleTexCoords);
    FragColor = sceneColor;
}
