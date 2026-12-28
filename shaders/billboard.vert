#version 420 core
layout(location = 0) in vec2 corner;
layout(location = 1) in vec4 centerAngle;
layout(location = 2) in vec4 velocitySoftness;
layout(location = 3) in vec3 sizeAlignment;
layout(location = 4) in vec4 tint;
layout(location = 5) in vec4 uvRect;

uniform mat4 view;
uniform mat4 projection;
uniform vec2 inverseExtent;
out vec2 local;
out vec2 atlasUV;
out vec4 color;
out float viewDepth;
flat out float softness;

void main() {
    vec3 center = (view * vec4(centerAngle.xyz, 1.0)).xyz;
    vec3 right = vec3(1.0, 0.0, 0.0);
    vec3 up = vec3(0.0, 1.0, 0.0);
    if (sizeAlignment.z == 1.0) {
        vec3 vertical = mat3(view)[1];
        vec3 tangent = cross(vertical, -center);
        if (dot(tangent, tangent) > 1e-8) {
            right = normalize(tangent);
            up = vertical;
        }
    } else if (sizeAlignment.z == 2.0) {
        vec3 speed = mat3(view) * velocitySoftness.xyz;
        // 透视除法的导数，沿视线运动的粒子保留默认朝向。
        vec2 direction = speed.xy * (-center.z) + center.xy * speed.z;
        if (dot(direction, direction) > 1e-8) {
            up = vec3(normalize(direction), 0.0);
            right = vec3(up.y, -up.x, 0.0);
        }
    }
    float c = cos(centerAngle.w), s = sin(centerAngle.w);
    // 远处小于像素的粒子按覆盖面积摊到相邻像素，避免细小光点只在命中像素中心时突然点亮。
    float pixelSize = 2.0 * max(-center.z, 0.0) * inverseExtent.y / projection[1][1];
    vec2 size = max(sizeAlignment.xy, vec2(2.0 * pixelSize));
    vec2 offset = mat2(c, s, -s, c) * (corner * size * 0.5);
    vec3 position = center + right * offset.x + up * offset.y;
    gl_Position = projection * vec4(position, 1.0);
    viewDepth = -position.z;
    local = corner;
    atlasUV = uvRect.xy + (corner * 0.5 + 0.5) * uvRect.zw;
    color = tint;
    color.a *= (sizeAlignment.x * sizeAlignment.y) / max(size.x * size.y, 1e-12);
    softness = velocitySoftness.w;
}
