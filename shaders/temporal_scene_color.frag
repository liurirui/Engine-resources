#version 330 core
in vec2 TexCoords;
out vec4 sceneColor;
uniform sampler2D resolved;
uniform sampler2D scene;
uniform vec2 jitterUV;
uniform bool sharpen;

vec3 sharpenColor(ivec2 pixel, ivec2 size, vec3 center)
{
    vec3 left = texelFetch(resolved, max(pixel - ivec2(1, 0), ivec2(0)), 0).rgb;
    vec3 right = texelFetch(resolved, min(pixel + ivec2(1, 0), size - 1), 0).rgb;
    vec3 bottom = texelFetch(resolved, max(pixel - ivec2(0, 1), ivec2(0)), 0).rgb;
    vec3 top = texelFetch(resolved, min(pixel + ivec2(0, 1), size - 1), 0).rgb;
    vec3 average = 0.25 * (left + right + top + bottom);
    vec3 lower = min(center, min(min(left, right), min(top, bottom)));
    vec3 upper = max(center, max(max(left, right), max(top, bottom)));
    // 只锐化供后处理消费的颜色；限制在局部范围内，避免过冲和跨帧累积。
    return clamp(center + 0.15 * (center - average), lower, upper);
}

void main()
{
    ivec2 size = textureSize(resolved, 0);
    ivec2 pixel = clamp(ivec2(TexCoords * vec2(size)), ivec2(0), size - 1);
    vec3 color = texelFetch(resolved, pixel, 0).rgb;
    if (sharpen) color = sharpenColor(pixel, size, color);
    sceneColor = vec4(color, texture(scene, TexCoords + jitterUV).a);
}
