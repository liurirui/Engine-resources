# 风汐岛人物素材来源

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

## 街区居民和城防卫兵

面包师、果商、铁匠、花艺师、乐师、送信人、卫兵和两种行人的模型分别使用 `Baker`、`Grocer`、`Smith`、`Weaver`、`Bard`、`Courier`、`Warden`、`Walker`、`Visitor` 文件名。带 `Pbr` 后缀的文件用于 PBR 场景。面包师独用的盘发和眼睛纹理等来源详见 [BakerSources.md](BakerSources.md)。

- PBR 版复用上文的 HM08 头颈、体型和表情目标、眼球、眉睫及皮肤、眼睛和发型素材。分别调整面部比例、眼位、发际、鬓发与胡须。NPR 版在风汐岛原有头部、发束和图集基础上调整五官与头饰。
- 两种风格的手部均基于 HM08 的手部网格，在离线制作时按职业和道具调整掌指姿势。卫兵和铁匠戴手套。指形已烘焙到模型中，沿用现有的手掌与前臂骨骼。
- 衣装和配饰沿用项目的 `Atelier`、`Tailoring` 等图集。披领、袖管、裙摆、挎包和乐器背带均为模型几何。各级细节使用同一份顶点与骨骼数据，模型内另外保存简化索引。
