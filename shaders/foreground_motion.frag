#version 330 core
in vec2 TexCoords;
out vec4 foregroundMotion;
uniform sampler2D sceneDepth;
uniform sampler2D velocity;
uniform sampler2D validityDepth;
uniform vec2 projectionZ;

void main()
{
    ivec2 size = textureSize(sceneDepth, 0);
    ivec2 center = clamp(ivec2(TexCoords * vec2(size)), ivec2(0), size - 1);
    ivec2 nearest = center;
    float depth = texelFetch(sceneDepth, center, 0).r;
    for (int y = -1; y <= 1; ++y) {
        for (int x = -1; x <= 1; ++x) {
            ivec2 pixel = clamp(center + ivec2(x, y), ivec2(0), size - 1);
            float candidate = texelFetch(sceneDepth, pixel, 0).r;
            if (candidate < depth) {
                depth = candidate;
                nearest = pixel;
            }
        }
    }
    foregroundMotion = vec4(0.0);
    if (depth >= 1.0) return;
    // 当前正向视深由透视投影的 Z 系数还原。无效前景仍遮挡后方的有效速度。
    foregroundMotion.a = projectionZ.y / (2.0 * depth - 1.0 + projectionZ.x);
    vec4 validity = texelFetch(validityDepth, nearest, 0);
    if (validity.r < 0.5) return;
    uvec3 bytes = uvec3(round(validity.gba * 255.0));
    foregroundMotion.rgb = vec3(texelFetch(velocity, nearest, 0).rg,
        uintBitsToFloat((bytes.x << 24u) | (bytes.y << 16u) | (bytes.z << 8u)));
}
