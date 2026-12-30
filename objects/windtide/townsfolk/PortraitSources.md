# 风汐岛文书官与圣女的人物素材来源

`ScribePbr.glb` 和 `CantorPbr.glb` 使用下列 [CC0 1.0](https://creativecommons.org/publicdomain/zero/1.0/) 人物素材进行离线制作。纹理文件放在各自 GLB 的同一目录。加载场景无需安装 MakeHuman 或联网。

## 头颈、面容和眨眼

- [MakeHuman HM08 资产与许可](https://github.com/makehumancommunity/makehuman/blob/a8bc2d54ff0ac92e78ff71431b1023eda42bf482/LICENSE.ASSETS.md)。基础网格与形体目标沿用 Data Collection AB、Joel Palmius 和 Jonas Hauquier 的署名。使用 [base.obj](https://github.com/makehumancommunity/makehuman/blob/a8bc2d54ff0ac92e78ff71431b1023eda42bf482/makehuman/data/3dobjs/base.obj) 的头颈、耳廓和眼睑拓扑，按两名成年角色分别混合 [macrodetails](https://github.com/makehumancommunity/makehuman/tree/a8bc2d54ff0ac92e78ff71431b1023eda42bf482/makehuman/data/targets/macrodetails) 中的 `african`、`asian`、`caucasian` 形体与 `young`、`old` 年龄目标。对齐各自眼位和领口，重建胸部至头部的颈部过渡权重。
- [表情目标](https://github.com/makehumancommunity/makehuman/tree/a8bc2d54ff0ac92e78ff71431b1023eda42bf482/makehuman/data/targets/expression/units/caucasian) 的 `mouth-corner-puller.target` 用于调整嘴角，`eye-right-closure.target` 用于估算上睑行程，镜像到另一侧后映射到现有眨眼关节。眼球采用 [high-poly](https://github.com/makehumancommunity/makehuman/tree/a8bc2d54ff0ac92e78ff71431b1023eda42bf482/makehuman/data/eyes/high-poly) 网格与绑定映射，去掉独立透明外壳，用曲面和清漆高光近似角膜。
- [eyebrows01](https://static.makehumancommunity.org/assets/assetpacks/eyebrows01.html) 的 `mind_eyebrows_04` 与 [eyelashes01](https://static.makehumancommunity.org/assets/assetpacks/eyelashes01.html) 的 `mind_eyelashes_02`，作者 Mindfront。沿原发束方向重新生成收尖的眉毛和睫毛，睫根按相邻眼睑权重参与眨眼。

## 发型与纹理

| 用途 | 来源与署名 | 导出文件及处理 |
| --- | --- | --- |
| 文书皮肤 | [skins02](https://static.makehumancommunity.org/assets/assetpacks/skins02.html) 的 `toigo_light_skin_male_freckles/young_lightskinned_male_diffuse_Freckles.png`，MargaretToigo | `Portraityoung_lightskinned_male_diffuse_Freckles.png` |
| 圣女皮肤 | [skins01](https://static.makehumancommunity.org/assets/assetpacks/skins01.html) 的 `onlytheghosts_young_eurasian_female/young_eurasian_female_diffuse.png`，OnlyTheGhosts | `BakerSkin.png`，与面包师共用来源 |
| 文书短发 | 项目按文书的 HM08 头骨轮廓制作偏分短发。发丝颜色沿用 [hair01](https://static.makehumancommunity.org/assets/assetpacks/hair01.html) 的 `toigo_inverted_bob/GoldenBlondHair.png`，MargaretToigo | 与圣女共用 `Portraitbob_inverted.png`。按发束方向展开 UV，并在材质中调整为深棕色 |
| 圣女金发 | [hair01](https://static.makehumancommunity.org/assets/assetpacks/hair01.html) 的 `toigo_inverted_bob/bob_inverted.obj` 与 `GoldenBlondHair.png`，MargaretToigo | `Portraitbob_inverted.png`。调整两侧发尾和头顶轮廓以适配头巾 |
| 文书与圣女的虹膜和巩膜 | [system_eye_materials01](https://static.makehumancommunity.org/assets/assetpacks/system_eye_materials01.html) 的 `makehuman_eye_diffuse_amber.png` 与 `makehuman_eye_diffuse_blue.png`，Bobby_03 | `PortraitAmberEyes.png` 与 `PortraitBlueEyes.png` |

两人共用项目离线生成的 `BakerGrain.png` 和 `BakerSurface.png`，与面包师所用的切线空间微表面法线及分区粗糙度一致。粗糙度在 G 通道。肤色、发色、眉睫颜色与眼睛的清漆参数由各自材质指定。

## 手部和动作

两人两种风格的手掌均使用上文 HM08 的手部拓扑及 UV，按托纸、执笔、合掌的姿势离线调整。PBR 双手使用角色自身皮肤纹理，NPR 双手使用 BakerSkin.png。手指随手掌关节运动，笔尖接触由现有前臂与手掌关键帧控制。两人的服装、道具及头饰沿用或重裁自风汐岛的原有资产。
