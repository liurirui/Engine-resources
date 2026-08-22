#version 330 core
layout (location = 0) out vec4 FragColor;

in vec2 TexCoords;

uniform sampler2D sceneTexture; // Source scene texture
uniform vec2 rippleCenter;      // Ripple center in screen UV
uniform float time;             // Animation time
uniform float waveAmplitude;    // Wave amplitude
uniform float waveFrequency;    // Wave frequency
uniform float waveSpeed;        // Wave propagation speed

void main() {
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
