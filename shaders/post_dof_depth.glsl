// 投影系数来自未抖动透视相机，设备深度为 [0,1]，视深为正的米数。
uniform sampler2D sceneDepth;
uniform vec2 projectionZ;
uniform vec2 depthOffset;
uniform float focusMeters;
uniform float lensScale;
uniform float maxRadius;

vec2 depthAndCoc(vec2 uv) {
    ivec2 size = textureSize(sceneDepth, 0);
    ivec2 texel = clamp(ivec2((uv + depthOffset) * vec2(size)), ivec2(0), size - 1);
    float depth = texelFetch(sceneDepth, texel, 0).r;
    float z = projectionZ.y / (2.0 * depth - 1.0 + projectionZ.x);
    return vec2(z, clamp(lensScale * (z - focusMeters) / z, -maxRadius, maxRadius));
}

float depthTolerance(float z) {
    return max(.015, .02 * z);
}
