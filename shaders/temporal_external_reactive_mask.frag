#version 330 core
in vec2 TexCoords;
out float response;
uniform vec2 reactiveMin;
uniform vec2 reactiveMax;

void main()
{
    // 包围盒比透明轮廓宽，使用中等响应值，以免大面积丢失历史。
    bool inside = all(greaterThanEqual(TexCoords, reactiveMin)) && all(lessThanEqual(TexCoords, reactiveMax));
    response = inside ? 0.5 : 0.0;
}
