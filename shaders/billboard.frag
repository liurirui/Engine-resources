#version 420 core
layout(location = 0) out vec4 hdr;
layout(location = 1) out vec4 emission;
in vec2 local;
in vec2 atlasUV;
in vec4 color;
in float viewDepth;
flat in float softness;
uniform sampler2D sceneDepth;
uniform sampler2D atlas;
uniform bool textured;
uniform bool additive;
uniform mat4 projection;
uniform vec2 inverseExtent;
uniform vec2 rasterOffset;

void main() {
    vec2 uv = gl_FragCoord.xy * inverseExtent + rasterOffset;
    ivec2 size = textureSize(sceneDepth, 0);
    float depth = texelFetch(sceneDepth, clamp(ivec2(uv * vec2(size)), ivec2(0), size - 1), 0).r;
    float surface = projection[3][2] / (2.0 * depth - 1.0 + projection[2][2]);
    float gap = surface - viewDepth;
    vec4 sprite = color;
    if (textured) sprite *= texture(atlas, atlasUV);
    else sprite.a *= 1.0 - smoothstep(0.04, 1.0, dot(local, local));
    if (gap <= 0.0) discard;
    float alpha = clamp(sprite.a, 0.0, 1.0);
    if (softness > 0.0) alpha *= smoothstep(0.0, softness, gap);
    if (alpha < 0.001) discard;
    hdr = vec4(sprite.rgb * alpha, alpha);
    emission = vec4(additive ? hdr.rgb : vec3(0.0), alpha);
}
