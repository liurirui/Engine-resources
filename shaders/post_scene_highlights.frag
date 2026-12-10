#version 330 core
layout (location = 0) out vec4 FragColor;
in vec2 TexCoords;
uniform sampler2D u_texture;
uniform vec2 thresholdKnee;

vec3 highlightsAt(vec2 uv) {
    vec3 color = max(texture(u_texture, uv).rgb, vec3(0.0));
    float luminance = dot(color, vec3(0.2126, 0.7152, 0.0722));
    if (luminance <= 0.0) return vec3(0.0);
    float excess = luminance - thresholdKnee.x;
    float contribution = max(excess, 0.0);
    if (thresholdKnee.y > 0.0) {
        float t = clamp(excess / thresholdKnee.y + 1.0, 0.0, 2.0);
        contribution = max(contribution, (0.25 * thresholdKnee.y) * t * t);
    }
    return color * (contribution / luminance);
}

void main() {
    vec2 halfTexel = 0.5 / vec2(textureSize(u_texture, 0));
    vec3 filtered = 0.25 * highlightsAt(TexCoords - halfTexel)
                  + 0.25 * highlightsAt(TexCoords + vec2(halfTexel.x, -halfTexel.y))
                  + 0.25 * highlightsAt(TexCoords + vec2(-halfTexel.x, halfTexel.y))
                  + 0.25 * highlightsAt(TexCoords + halfTexel);
    FragColor = vec4(filtered, 1.0);
}
