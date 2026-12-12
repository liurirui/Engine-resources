#version 420 core

layout(location = 0) out vec4 SceneOutline;

uniform sampler2D sceneDepth;
uniform sampler2D outlineSeeds;
uniform vec2 displayPixelsPerScenePixel;
uniform int searchRadius;

void main() {
    ivec2 pixel = ivec2(gl_FragCoord.xy);
    ivec2 dimensions = textureSize(sceneDepth, 0);
    float targetDepth = texelFetch(sceneDepth, pixel, 0).r;
    vec4 best = vec4(0.0);
    float bestDistance = 1e8;
    float bestDepth = 1e8;
    for (int y = -searchRadius; y <= searchRadius; ++y) {
        for (int x = -searchRadius; x <= searchRadius; ++x) {
            ivec2 source = pixel + ivec2(x, y);
            if (any(lessThan(source, ivec2(0))) || any(greaterThanEqual(source, dimensions))) continue;
            vec4 seed = texelFetch(outlineSeeds, source, 0);
            if (seed.a <= 0.0) continue;
            float pixels = length(vec2(x, y) * displayPixelsPerScenePixel);
            float coverage = clamp(seed.a + 0.5 - pixels, 0.0, 1.0);
            if (coverage <= 0.0 || pixels > bestDistance) continue;
            float depth = texelFetch(sceneDepth, source, 0).r;
            // 用设备深度判断顺序，实际可分辨的近处表面都能遮住后方的线。
            if (targetDepth < depth || (pixels == bestDistance && depth >= bestDepth)) continue;
            best = vec4(seed.rgb, coverage);
            bestDistance = pixels;
            bestDepth = depth;
        }
    }
    if (best.a == 0.0) discard;
    SceneOutline = best;
}
