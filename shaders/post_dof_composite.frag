#version 420 core
#include "post_dof_depth.glsl"
in vec2 TexCoords;
uniform sampler2D sceneColor;
uniform sampler2D blurredNear;
uniform sampler2D blurredFar;
uniform sampler2D blurredDepth;
uniform vec2 fullExtent;
layout(location = 0) out vec4 result;
#ifdef ENGINE_DOF_COC
layout(location = 1) out vec4 circleOfConfusion;
#endif

void main() {
    vec4 original = texture(sceneColor, TexCoords);
    vec2 surface = depthAndCoc(TexCoords);
#ifdef ENGINE_DOF_COC
    circleOfConfusion = vec4(surface.y, surface.x, 0.0, 1.0);
#endif
    ivec2 extent = textureSize(blurredNear, 0);
    // 筛选按显示网格的 2×2 块构建。奇数尺寸下不能把取整后的半分辨率当作缩放比例。
    vec2 position = .5 * fullExtent * TexCoords - .5;
    ivec2 first = ivec2(floor(position));
    vec2 fraction = fract(position);
    vec4 nearSum = vec4(0.0);
    vec4 farSum = vec4(0.0);
    for (int y = 0; y < 2; ++y) {
        for (int x = 0; x < 2; ++x) {
            ivec2 p = clamp(first + ivec2(x, y), ivec2(0), extent - 1);
            vec2 depth = texelFetch(blurredDepth, p, 0).rg;
            vec2 tent = mix(1.0 - fraction, fraction, bvec2(x != 0, y != 0));
            float spatial = tent.x * tent.y;
            float tolerance = depthTolerance(surface.x);
            if (depth.x <= surface.x + tolerance) {
                vec4 sampleNear = texelFetch(blurredNear, p, 0);
                nearSum += vec4(sampleNear.rgb, 1.0) * (sampleNear.a * spatial);
            }
            if (abs(depth.y - surface.x) <= tolerance) {
                vec4 sampleFar = texelFetch(blurredFar, p, 0);
                float weight = smoothstep(.5, 2.0, min(sampleFar.a, surface.y)) * spatial;
                farSum += vec4(sampleFar.rgb, 1.0) * weight;
            }
        }
    }
    // 焦平面原图只可能被位于它前方、确实覆盖该像素的虚化近物遮住。
    vec3 farColor = mix(original.rgb, farSum.rgb / max(farSum.a, .00001), farSum.a);
    result = vec4(mix(farColor, nearSum.rgb / max(nearSum.a, .00001), nearSum.a), original.a);
}
