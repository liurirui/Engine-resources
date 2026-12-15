#version 330 core
in vec2 TexCoords;
out float response;
#ifdef ENGINE_VISIBLE_TRANSPARENCY
uniform sampler2D emissiveCoverage;
uniform vec2 jitterUV;

void main()
{
    // 与 scene_history 的 HDR 重建采用相同的双线性足迹。先二值化，微弱覆盖也不会被 R8 量化抹掉。
    response = texture(emissiveCoverage, TexCoords + jitterUV).a > 0.0 ? 1.0 : 0.0;
}
#else
uniform vec2 reactiveMin;
uniform vec2 reactiveMax;

void main()
{
    // 包围盒比透明轮廓宽，使用中等响应值，以免大面积丢失历史。
    bool inside = all(greaterThanEqual(TexCoords, reactiveMin)) && all(lessThanEqual(TexCoords, reactiveMax));
    response = inside ? 0.5 : 0.0;
}
#endif
