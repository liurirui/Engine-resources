// 俯视深度按世界高度比较，与太阳方向和相机深度无关。
uniform sampler2D precipitationDepth;
uniform mat4 precipitationClip;
uniform bool hasPrecipitationDepth;

float openSky(vec3 position, float bias, bool filterEdges) {
    vec3 uvz = (precipitationClip * vec4(position, 1.0)).xyz * 0.5 + 0.5;
    if (any(lessThan(uvz, vec3(0.0))) || any(greaterThan(uvz, vec3(1.0)))) return 1.0;
    float z = uvz.z - bias;
    if (!filterEdges) return step(z, textureLod(precipitationDepth, uvz.xy, 0.0).r);
    // 先比较再插值，防止屋顶与街道两层深度混合出虚假的遮挡高度。
    vec2 texels = vec2(textureSize(precipitationDepth, 0));
    vec2 pixel = uvz.xy * texels - 0.5;
    // 在四个纹素的交点取一组深度，重排为下行左右、上行左右。插值仍使用原始位置。
    vec2 center = (floor(pixel) + 1.0) / texels;
    vec4 exposure = step(vec4(z), textureGather(precipitationDepth, center).wzxy);
    vec2 t = fract(pixel);
    return mix(mix(exposure.x, exposure.y, t.x), mix(exposure.z, exposure.w, t.x), t.y);
}
