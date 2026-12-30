# 风汐岛 PBR 面包师的资产来源

`BakerPbr.glb` 在离线制作时使用了下列 [CC0 1.0](https://creativecommons.org/publicdomain/zero/1.0/) 资源。场景运行时只需要最终的 GLB 和它引用的纹理，无需安装 MakeHuman 或下载资源包。

| 用途 | 来源与作者 | 处理 |
| --- | --- | --- |
| 头颈、手、眼球与眼睑 | [MakeHuman HM08 资源及许可](https://github.com/makehumancommunity/makehuman/blob/a8bc2d54ff0ac92e78ff71431b1023eda42bf482/LICENSE.ASSETS.md)，基础网格署名 Data Collection AB、Joel Palmius、Jonas Hauquier | 使用 `base.obj`、成年女性形体目标、嘴角与闭眼目标，以及 `high-poly` 眼球。截取可见部位，调整脸型、握姿、眼睑权重并绑定到面包师骨架。 |
| 皮肤颜色 | [skins01](https://static.makehumancommunity.org/assets/assetpacks/skins01.html)，OnlyTheGhosts | `onlytheghosts_young_eurasian_female/young_eurasian_female_diffuse.png` 保存为 `BakerSkin.png`。 |
| 盘发与发色 | [hair01](https://static.makehumancommunity.org/assets/assetpacks/hair01.html)，Elvaerwyn | 按 `elvs_reverse_french_braid_bun` 的绑定数据适配 `rev_fr_braidbun1.obj`，调整发际线。将 `elvs_french_braid_variation/braid01_diffuse_mahogany.png` 保存为 `BakerHair.png`。 |
| 眉毛与睫毛 | [eyebrows01](https://static.makehumancommunity.org/assets/assetpacks/eyebrows01.html)、[eyelashes01](https://static.makehumancommunity.org/assets/assetpacks/eyelashes01.html)，Mindfront | 适配 `mind_eyebrows_04` 和 `mind_eyelashes_02`，精简发丝并共用头发材质。 |
| 虹膜与巩膜 | [system_eye_materials01](https://static.makehumancommunity.org/assets/assetpacks/system_eye_materials01.html)，Bobby_03 | `bobby_03_diffuse_hazel_eyes/makehuman_eye_diffuse_hazel.png` 保存为 `BakerEyes.png`。 |

服装、皮具、面包和提篮沿用项目材质图集，按角色体型重新制作或调整。皮肤的切线空间法线 `BakerGrain.png` 与分区粗糙度 `BakerSurface.png` 在离线阶段生成。粗糙度写入 G 通道。

两个实例沿用项目的「提篮闲谈」动作。「提篮慢行」按左右脚交替支撑离线解算，片段只包含原地步态。沿路径行走需要由场景另外驱动根节点，每个 1.25 秒周期对应约 0.741 米。
