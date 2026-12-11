# SMAA 1x 参考资源

版本固定为 [SMAA 2.8 参考实现](https://github.com/iryoku/smaa/tree/71c806a838bdd7d517df19192a20f0c61b3ca29d)。版权和 MIT 许可见 [LICENSE.txt](LICENSE.txt)。

- `AreaTex.png` 从上游 `Textures/AreaTex.h` 的 160×560 RG8 数据无损写入 PNG 的 R/G，B 为零。
- `SearchTex.png` 从 `Textures/SearchTex.h` 的 64×16 R8 数据无损写入 PNG 的 R，G/B 为零。两张表保留上游行顺序，AssetManager 按线性 RGBA8 上传。Shader 在 LOD 0 线性取样，坐标钳制到纹素中心。
- `display_smaa.frag` 复用上游 `SMAA.hlsl` 的 GLSL 3 路径与 High 配置，集成变更包括查找表坐标钳制、线性显示 RGB 的感知亮度估计，以及三个渲染阶段和调试入口。局部对比、双轴和对角搜索、权重与邻域混合使用同一套查找表。
