#version 330 core
in vec2 TexCoords;
out vec4 reprojected;
uniform sampler2D currentHistory;
uniform sampler2D previousHistory;
uniform sampler2D velocity;
uniform sampler2D validity;
uniform vec2 jitterUV;

void main()
{
    reprojected = vec4(0.0);
    ivec2 size = textureSize(velocity, 0);
    ivec2 pixel = clamp(ivec2(floor((TexCoords + jitterUV) * vec2(size))), ivec2(0), size - 1);
    ivec2 stablePixel = clamp(ivec2(floor(TexCoords * vec2(size))), ivec2(0), size - 1);
    if (texelFetch(currentHistory, stablePixel, 0).a <= 0.0 || texelFetch(validity, pixel, 0).r < 0.5) return;
    // 速度是稳定坐标的当前减前帧，只在选取当前速度纹素时使用光栅抖动。
    vec2 previousUV = TexCoords - texelFetch(velocity, pixel, 0).rg;
    if (!all(greaterThanEqual(previousUV, vec2(0.0))) || !all(lessThan(previousUV, vec2(1.0)))) return;
    float previousDepth = texelFetch(previousHistory, ivec2(floor(previousUV * vec2(size))), 0).a;
    if (previousDepth > 0.0) reprojected = vec4(texture(previousHistory, previousUV).rgb, previousDepth);
}
