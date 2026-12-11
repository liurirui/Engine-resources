#version 330 core
in vec2 TexCoords;
out vec4 validatedHistory;
uniform sampler2D reprojectedHistory;
uniform sampler2D validityDepth;
uniform vec2 jitterUV;

void main()
{
    ivec2 size = textureSize(validityDepth, 0);
    ivec2 pixel = clamp(ivec2(floor((TexCoords + jitterUV) * vec2(size))), ivec2(0), size - 1);
    vec4 motionData = texelFetch(validityDepth, pixel, 0);
#ifdef ENGINE_FOREGROUND_MOTION
    float expected = motionData.b;
#else
    uvec3 bytes = uvec3(round(motionData.gba * 255.0));
    float expected = uintBitsToFloat((bytes.x << 24u) | (bytes.y << 16u) | (bytes.z << 8u));
#endif
    ivec2 historySize = textureSize(reprojectedHistory, 0);
    ivec2 stablePixel = clamp(ivec2(floor(TexCoords * vec2(historySize))), ivec2(0), historySize - 1);
    vec4 history = texelFetch(reprojectedHistory, stablePixel, 0);
    // 两个距离都属于前一视空间。绝对项以世界单位计量，相对项给远处表面的量化和重投影误差留出余量。
    float tolerance = 0.01 + 0.01 * expected;
    validatedHistory = expected > 0.0 && history.a > 0.0 && abs(history.a - expected) <= tolerance ? history : vec4(0.0);
}
