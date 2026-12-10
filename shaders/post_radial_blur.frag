#version 330 core
layout (location = 0) out vec4 FragColor;

in vec2 TexCoords;

uniform sampler2D sceneTexture;
uniform vec2 center;
uniform float strength;
uniform int pixelTaps;
uniform vec2 radiusRangePx;
uniform float maxLengthPx;
uniform float sourceWeight;

vec3 pixelRadial(vec3 source) {
    vec2 extent = vec2(textureSize(sceneTexture, 0));
    vec2 toCenterPx = (center - TexCoords) * extent;
    float radius = length(toCenterPx);
    if (radius <= radiusRangePx.x || strength == 0.0 || maxLengthPx == 0.0 || sourceWeight == 1.0)
        return source;

    float fade = radiusRangePx.y > radiusRangePx.x ? smoothstep(radiusRangePx.x, radiusRangePx.y, radius) : 1.0;
    float reachPx = min(radius * strength, maxLengthPx) * fade;
    // The segment ends at or before the clamped center, so all taps stay inside the viewport.
    vec2 reachUV = (toCenterPx / radius) * reachPx / extent;
    vec3 sum = vec3(0.0);
    for (int tap = 1; tap <= pixelTaps; ++tap) {
        sum += texture(sceneTexture, TexCoords + reachUV * (float(tap) / float(pixelTaps))).rgb;
    }
    return mix(sum / float(pixelTaps), source, sourceWeight);
}

void main() {
    if (pixelTaps > 0) {
        vec4 source = texture(sceneTexture, TexCoords);
        FragColor = vec4(pixelRadial(source.rgb), source.a);
        return;
    }
    const int tapCount = 10;
    const float tapWeight = 0.1;
    vec2 direction = TexCoords - center;
    vec3 color = texture(sceneTexture, TexCoords).rgb;

    for (int tap = 1; tap <= tapCount; ++tap) {
        float distance = float(tap) / float(tapCount);
        vec2 offset = direction * distance * strength;
        color += texture(sceneTexture, TexCoords - offset).rgb * tapWeight;
    }

    FragColor = vec4(color / (1.0 + float(tapCount) * tapWeight), 1.0);
}
