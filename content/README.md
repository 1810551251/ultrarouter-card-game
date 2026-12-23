# 卡牌与敌方单位

游戏内容集中在 `content/`。每个单位的规则、图鉴信息和图片归同一个目录所有；根目录 `assets/` 只保留公共场景与界面素材。

新增或重绘角色前先按 [美术交付规范](ART-SPEC.md) 准备素材：当前每个单位必需卡面 `portrait.webp` 与透明战斗立绘 `portrait-cut.webp` 两张；规范同时说明尺寸、脚底落点、朝向、Boss 要求，以及尚需代码扩展的头像、技能特写与动作包。

```text
content/
  cards/index.json                  # 271 张角色卡的图鉴顺序
  cards/c01/card.json               # 灯里：属性、技能、介绍、图片与特效色
  cards/c01/assets/portrait.webp    # 图鉴/卡面
  cards/c01/assets/portrait-cut.webp # 战斗立绘
  enemies/index.json                # 普通敌人顺序
  enemies/wolf/enemy.json
  enemies/wolf/assets/...
  bosses/index.json                 # 首领顺序
  bosses/abyss-lord/boss.json
  bosses/abyss-lord/assets/...
```

修改角色时只编辑对应的 `card.json`；普通敌人与首领分别编辑 `enemy.json`、`boss.json`。角色 ID 保持稳定，显示名称可以修改。`img`、`battleImg` 必须指向本单位的 `assets/` 内已有 WebP；`fxColor` 是角色演出配色。首领的旧版立绘另存为 `assets/legacy-cut.webp`。

战斗工作台全量同步使用 `python scripts/sync-battle-source.py WORKBENCH_DIRECTORY`，再运行目录生成器。当前已接入 271 张配置完成的卡，原有 48 张预览卡已转为可获取角色。属性、职业、初始星级及技能按来源更新，独有资源和技能分支由服务端嵌入引擎执行。已有经济稀有度与获取渠道保持稳定，来源档位有差异时以 `sourceRarity` 和原图鉴档案记录；新增来源 S 映射 SR、A/B 映射 R。图片只补齐缺失文件，导入器不解码图片。

维护步骤：

1. 修改已有单位，或新增一个 ID 目录，将 ID 加入所属 `index.json` 的 `ids` 列表。
2. 在项目根目录执行 `python scripts/sync-catalog.py`（或 `npm run catalog:sync`）。
3. 检查生成的 `frontend/js/data/data.js` 与 `backend/model/catalogs/gacha_catalog.json` 差异，再执行 `python scripts/sync-catalog.py --check`。提交源目录和生成文件。

`GIRLS`、`ENEMY_TPL`、`UNIT_ASSET_ALIASES` 是生成区块，禁止手工维护。其余关卡与系统配置暂沿用原目录。客户端目录用于显示；正式玩法、账户与奖励仍由后端的嵌入目录和服务器结算决定，浏览器不能上传规则覆盖它们。

卡的 `sources` 是获取白名单，省略即只进常驻召唤（`summon`）；填写后不隐含常驻。`world` 标记强者世界资格，轮值 SSR 碎片还须在 `gacha_world.json` 的生效排期中列明；2026-11-30 起仅排入解弦川，普通整卡结果从现有常驻召唤池取 SSR／SR／R，不能据 `world` 标签把限定 SSR 当作普通整卡发放。`voyage` 对应副本碎片，`growth` 对应许愿及周常自选碎片，`starter` 对应首核心自选，`crew` 对应初始队伍。碎片不自动开卡，可在图鉴用同卡 R 20 / SR 50 / SSR 80 枚合成；既有角色和已持有的碎片保留。当前概率、奖励与旧期兼容规则见 [PR10 修订](../docs/pr10-revision/README.md)。

## 第十三声钟

`index.json` 定义图鉴顺序。前四章的敌人由 `backend/model/gacha_voyage.go` 按 ID 选取。普通波次按 `bellPool` 顺序循环，首领波次按 `bellBoss` 读取两名 `escorts`，分别在 0、2 号位保护 4 号位的首领。周常单独投放星蚀巨像，保留元素轮换。关联规则见 `backend/model/gacha_game_battle.go`。

`fxColor`、`fxAccent`、`motif`、`ultSeal` 分别控制主色、辅色、命中特效及技能印章。弥夜的 `phase` 另配 `phase-two.webp` 与 `phase-two-cut.webp`，并单独填写普攻、大招和技能说明。服务端在弥夜达到半血时发出 `bell-unwind`，战报以 `identity.bellPhase` 更新形态。客户端仅按战报换装，回放时不会根据血量推测形态。

修改技能数值时同时更新 `backend/runtime/combat.js` 和单位说明，运行 `python scripts/sync-counterplay-runtime.py` 同步嵌入脚本，再按上面的步骤同步目录。`content/monsters` 使用独立的章节与战斗规则。

`legacyImages` 保存旧战报的图片路径映射。生成器将其汇总为 `UNIT_ASSET_ALIASES`；播放旧战报时通过 `unitAsset()` 解析，不需要在根 `assets/` 保留重复图片。`SOURCE.lock.json` 是原始导入快照，保留旧路径与原始哈希用于追溯；本次移植前的内容备份与逐文件哈希记录保存在本地 `.local/port-backup/content/`。

预览只公开图片与生成后的前端文件，`card.json` 等维护源不作为游戏 API。发布白名单只允许内容配置、索引、这份说明和 WebP，不包含宿主服务、凭据或本地 mock 数据。
