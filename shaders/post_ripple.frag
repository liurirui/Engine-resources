#version 330 core
layout (location = 0) out vec4 FragColor;

in vec2 TexCoords;

uniform sampler2D sceneTexture; // Source scene texture
uniform vec2 rippleCenter;      // Ripple center in screen UV
uniform float time;             // Animation time
uniform float waveAmplitude;    // Wave amplitude
uniform float waveFrequency;    // Wave frequency
uniform float waveSpeed;        // Wave propagation speed
uniform int pixelRipple;
uniform float amplitudePx;
uniform float wavelengthPx;
uniform float radiusPx;
uniform float frontPx;
uniform float phasePx;

vec2 displacedPixelUV(vec2 uv) {
    vec2 extent = vec2(textureSize(sceneTexture, 0));
    vec2 offsetPx = (uv - rippleCenter) * extent;
    float distancePx = length(offsetPx);
    if (amplitudePx == 0.0 || distancePx >= radiusPx || distancePx > frontPx) return uv;
    float phase = 6.2831853 * ((distancePx - phasePx) / wavelengthPx);
    float displacement = amplitudePx * (1.0 - distancePx / radiusPx) * sin(phase);
    vec2 direction = offsetPx / max(distancePx, 1.0);
    return clamp(uv + direction * displacement / extent, vec2(0.0), vec2(1.0));
}

void main() {
    if (pixelRipple != 0) {
        FragColor = texture(sceneTexture, displacedPixelUV(TexCoords));
        return;
    }
    // Distance from current fragment to ripple center
    vec2 uv = TexCoords - rippleCenter;
    float dist = length(uv);
    // Use distance to calculate wave shape.
    float ripple = sin(dist * waveFrequency - time * waveSpeed) * waveAmplitude / (dist + 1.0);
    // Offset UV coordinates by the ripple amount.
    vec2 rippleTexCoords = TexCoords + uv * ripple;
    rippleTexCoords = clamp(rippleTexCoords, vec2(0.0), vec2(1.0));
    // Sample displaced scene color.
    vec4 sceneColor = texture(sceneTexture, rippleTexCoords);
    // Output final color.
    FragColor = sceneColor;
}
