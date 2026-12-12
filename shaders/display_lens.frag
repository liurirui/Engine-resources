#version 420 core
in vec2 TexCoords;
uniform sampler2D screenTexture;
uniform vec3 optics;
uniform vec3 finish;
uniform float imageAspect;
uniform int grainSeed;
layout(location = 0) out vec4 result;

float grainValue(uvec2 pixel, uint seed) {
    uint bits = (pixel.x * 1973u + pixel.y * 9277u) ^ (seed * 26699u + 911u);
    bits = (bits ^ (bits >> 16u)) * 0x7feb352du;
    bits = (bits ^ (bits >> 15u)) * 0x846ca68bu;
    bits ^= bits >> 16u;
    return float(bits & 0x00ffffffu) / 16777216.0;
}

void main() {
    // 以像高的一半为半径单位，先做逆向镜头映射，再以同一中心分离 RGB。
    vec2 aspect = vec2(imageAspect, 1.0);
    vec2 point = (2.0 * TexCoords - 1.0) * aspect;
    float radiusSquared = dot(point, point);
    vec2 position = .5 * point / (aspect * optics.z);
    // 半径映射 r(1 + kr²) 的导数为 1 + 3kr²。在最远角落也保持正导数，
    // 并分别限制三个颜色通道，避免色差偏移使边角折回。
    float minimum = -.95 / (3.0 * (imageAspect * imageAspect + 1.0));
    vec3 curvature = max(vec3(optics.x) + vec3(optics.y, 0.0, -optics.y), vec3(minimum));
    vec3 displacement = 1.0 + curvature * radiusSquared;
    vec4 color = texture(screenTexture, .5 + position * displacement.g);
    if (optics.y > 0.0) {
        color.r = texture(screenTexture, .5 + position * displacement.r).r;
        color.b = texture(screenTexture, .5 + position * displacement.b).b;
    }

    float vignette = smoothstep(finish.y, finish.y + .45, sqrt(radiusSquared));
    color.rgb *= 1.0 - finish.x * vignette;
    if (finish.z > 0.0) {
        float gray = clamp(dot(color.rgb, vec3(.2126, .7152, .0722)), 0.0, 1.0);
        uvec2 pixel = uvec2(gl_FragCoord.xy);
        uint seed = uint(grainSeed);
        float noise = grainValue(pixel, seed) + grainValue(pixel, seed ^ 0xf3a1u) - 1.0;
        color.rgb = clamp(color.rgb + noise * finish.z * (4.0 * gray * (1.0 - gray)), 0.0, 1.0);
    }
    result = color;
}
