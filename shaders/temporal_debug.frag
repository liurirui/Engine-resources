#version 330 core
in vec2 TexCoords;
out vec4 displayColor;
uniform int mode;
uniform int available;
uniform int hasPrevious;
uniform float exposure;
uniform vec2 jitterUV;
uniform sampler2D firstInput;
uniform sampler2D secondInput;
uniform sampler2D thirdInput;
uniform sampler2D fourthInput;

void main()
{
    ivec2 size = textureSize(firstInput, 0);
    ivec2 stable = clamp(ivec2(TexCoords * vec2(size)), ivec2(0), size - 1);
    ivec2 raster = clamp(ivec2((TexCoords + jitterUV) * vec2(size)), ivec2(0), size - 1);
    vec4 first = texelFetch(firstInput, stable, 0);
    vec3 rgb = vec3(0.0);
    if (mode == 1 || mode == 3) {
        if ((available & 1) != 0) rgb = 1.0 - exp(-max(first.rgb, vec3(0.0)) * exposure);
    } else if (mode == 2 && (available & 1) != 0) {
        vec4 motion = texelFetch(firstInput, raster, 0);
        if (motion.b > 0.0) rgb = vec3(clamp(0.5 + motion.rg * vec2(size) / 16.0, 0.0, 1.0), 0.5);
    } else if (mode == 4) {
        // 蓝：没有前帧；紫：阶段不可用；黑：背景；黄：无运动；橙：当前分层；红：越界；青：前深度拒绝；绿：接受。
        if (hasPrevious == 0) rgb = vec3(0, 0, 1);
        else if (available != 15) rgb = vec3(1, 0, 1);
        else if (first.a > 0.0) {
            vec4 motion = texelFetch(secondInput, raster, 0);
            vec2 uv = TexCoords - motion.rg;
            if (motion.b <= 0.0) rgb = vec3(1, 1, 0);
            else if (abs(first.a - motion.a) > 0.01 + 0.01 * first.a) rgb = vec3(1, 0.5, 0);
            else if (any(lessThan(uv, vec2(0))) || any(greaterThanEqual(uv, vec2(1)))) rgb = vec3(1, 0, 0);
            else if (texelFetch(thirdInput, stable, 0).a <= 0.0 || texelFetch(fourthInput, stable, 0).a <= 0.0) rgb = vec3(0, 1, 1);
            else rgb = vec3(0, 1, 0);
        }
    } else if (mode == 5 && (available & 3) == 3) {
        vec3 delta = abs(first.rgb - texelFetch(secondInput, stable, 0).rgb);
        rgb = delta / (1.0 + delta);
    } else if (mode == 6 && (available & 1) != 0) {
        rgb = vec3(first.r);
    }
    displayColor = vec4(rgb, 1.0);
}
