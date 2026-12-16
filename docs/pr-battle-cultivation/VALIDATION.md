# 统一战斗、十二星觉醒与角色培养｜合并验证记录

验证日期为 2026 年 12 月 15 日（北京时间）。改动基线为 `9ec99d0dc37cf2883ccea0ce023596313610e27d`，受测版本为本次工作区的游戏代码。以下结果来自本地隔离测试、参考项目对照和浏览器实测。测试汇总、两份战斗运行文件的 SHA256 和截图校验值见[验证数据](data/validation.json)。

## 1. 执行结果

| 检查 | 实际结果 | 覆盖内容 |
| --- | ---: | --- |
| 参考项目卡牌目录 | 1,364 个文件一致 | 相对路径、文件集合及逐文件 SHA256 |
| 固定输入战斗对照 | 363 场一致 | 常规、章节、试炼塔三个入口的完整返回值 |
| Node 界面与业务测试 | 281 项通过 | 导航、培养、图鉴、分解与重生、战报回放、服务端校验 |
| Node 战斗测试 | 62 项通过 | 技能执行、双方阵容、跨波状态、十二星路线、章节与试炼塔 |
| Node 补充回归 | 65 项通过 | 装备操作与兼容性、界面交互 |
| Python 发布测试 | 58 项通过 | 五组分别为 9、21、5、18、5 项 |
| Go 专项测试 | 通过 | 战斗、觉醒迁移、许愿、重生、竞技场、冒险、公会等模型用例 |
| `TestGachaAuthorityDatabaseMatrix` | 三库通过 | SQLite、MySQL 8.4、PostgreSQL 16 |
| 发布扫描 | 2,381 个文件通过 | 4 处命中已有样例或标签审核记录 |

三组 Node 测试合计 **408 项通过，0 失败，0 跳过**。下文的 542 条路线是战斗测试内部的覆盖样本。Go 专项测试与三库测试分别运行，三库验证启用了 `GACHA_REQUIRE_DB_MATRIX=1`。

## 2. 参考项目资源与实战对照

`content/cards/` 包含 271 份角色配置、1 份索引、592 张 WebP 和 500 张 PNG。其中特效目录共 550 个文件，本次新增 500 张 PNG 和 46 张 WebP。比较时先核对两端的相对路径集合，再逐文件计算 SHA256。角色目录以外另核对了战斗状态贴图和训练木人素材。

战斗对照在两个独立的 JavaScript 环境中加载参考版与本次版的 `gacha_battle_runtime.json`。每次调用向双方传入相同请求的独立副本，确认参考战报包含事件，再逐字段比较完整结果。对照使用空装备，关闭本次新增的十二星觉醒效果。

| 入口 | 样本与输入 | 一致 | 差异 | 异常 |
| --- | --- | ---: | ---: | ---: |
| `FrostNativeBattle` | 每位角色各一场，双方各两人，初始怒气 100，种子 196613，最多 12 回合 | 271 | 0 | 0 |
| `FrostMigrationServer` | 按角色目录每 6 位组队，使用选定塔层的敌方阵容与环境作为章节输入 | 46 | 0 | 0 |
| `FrostTowerServer` | 同组阵容按楼层目标等级与倍率调整，路线 `ward`，祝福 `edge` | 46 | 0 | 0 |
| **合计** | **三个入口覆盖全部 271 位角色** | **363** | **0** | **0** |

章节和塔的最后一队从目录开头补足六位，种子为 `196613 + 本组第一位角色的零起始序号`。依次循环选取第 1、5、10、49、50、51、100、150、200、250、300、350、400、450、500 层。结论适用于上述阵容、种子和装备条件。

另有独立测试将被测角色速度设为 999，确保其在被击倒前实际出手。该设置只用于检查技能执行和战报合法性，363 场对照使用角色原始速度。回放回归还覆盖逐段吸盾、反震致死、沉默后保留怒气、额外行动和跨波状态继承。见[战斗测试](../../tests/battle-source-sync-check.js)。

## 3. 觉醒路线与旧存档折算

按每组最多 6 人组队，同一角色在我方选择第一条路线，在敌方选择第二条路线。逐个检查 542 名参战单位各自触发一次主路线星冕和一次副轨微光，并检查 12 种方向均有五阶效果说明。另用指定阵容覆盖破盾再动、护盾反震、跨波猎印、星偶抵挡、致命伤救援和复活等触发顺序。前两阶及部分触发条件的具体数值由本次实现补齐，可对照[界面说明](../../frontend/js/features/progression/role-effects.js)与[战斗结算](../../backend/runtime/role-awakening.js)。

存档测试构造旧版 30 节点记录，经服务端编码、解码后检查五环进度。折算先按旧价计算已花碎片，再依次购买新环的星辉等级和星枢核，余量退回。下表只计觉醒投入。

| 旧进度 | 旧投入 | 新进度 | 立即退回 | 仍计入重生返还 |
| --- | ---: | --- | ---: | ---: |
| 首层 5／3／0 | 80 | 初照两颗星辉各 3 级，待突破 | 20 | 60 |
| 首层 5／5／5 | 150 | 初照完成，引潮两颗星辉各 2 级 | 0 | 150 |
| 全部 30 节点各 5 级 | 9,900 | 五环共 35 步全部完成 | 8,910 | 990 |

每组另有 7 枚库存碎片和 700 枚已记录的升星投入。重复加载后再整卡重生，最终碎片应为 `7 + 700 + 旧觉醒投入`。满觉样本最终共 10,607 枚。另检查账本不足、容量超限、首次投入后换线被拒、重生后可重新选择，以及冻结队伍沿用原属性。见[觉醒与迁移用例](../../backend/model/gacha_role_awakening_test.go)和[队伍快照用例](../../backend/model/gacha_artifact_compatibility_test.go)。

## 4. 分解、重生与碎片许愿

| 操作 | 核对内容 | 主要用例 |
| --- | --- | --- |
| 卡牌分解与重生 | 留存副本、编队限制、配装退回、培养投入返还、返还超限时整笔拒绝 | [卡牌回收](../../backend/model/gacha_card_exchange_test.go) |
| 芯片、奇物、宝石重生 | 同款批量处理、库存不足、返还后超容量、高品质已升等级按红色经验折算 | [装备重生](../../backend/model/gacha_curios_test.go) |
| 四类物品共八种操作 | 预览、二次确认、保护已保存的队伍、确认后只提交一次 | [回收界面](../../tests/artifact-controls-check.js) |
| 许愿 | 拒绝超出稀有度或获取来源限制的目标，允许 S 级苗白檐，计入旧版当天已用次数 | [许愿资格](../../backend/model/gacha_world_test.go) |

## 5. 页面与交互证据

浏览器截图使用本地模拟账号和实际图片资源。另运行的 DOM 交互脚本屏蔽图片请求，检查头像横坐标、右侧菜单数量、装备悬停位置、切卡后的培养项和装配弹层。截图与交互断言分别采集。

| 场景 | 核对结果 | 实拍 |
| --- | --- | --- |
| 1,440 × 900 桌面 | 左侧头像单列，中央角色与装备详情并排，右侧 17 项纵向排列 | [装备页](data/equipment-desktop.png) |
| 390 × 844 手机竖屏 | 头像与培养菜单分列两侧，点技能加点后中央定位到技能详情 | [首页](data/cultivation-mobile.png) · [技能加点](data/skills-mobile.png) |
| 390 × 844 战斗回放 | 角色名、星冕和触发效果同屏显示 | [星垒天幕](data/crown-mobile.png) |
| 320、390、844、1,440 像素宽 | 逐项打开 17 个培养入口，页面无横向溢出，未记录 JavaScript 异常 | 另行逐项检查 |

图鉴另抽查灯里「火焰乱舞」和乔反律「回声裁定」。两处说明均与角色配置一致，特效图片请求返回 HTTP 200，画布分别记录到 52 次和 60 次绘制。对应配置见[灯里](../../content/cards/c01/card.json)与[乔反律](../../content/cards/xs238/card.json)。

## 6. 合并与发布范围

配套更新 `index.html`、前端清单、静态资源、游戏模型和共享战斗运行文件。宿主后端需要 Node.js 24 或更高版本。两份旧的章节和塔运行文件已合并，塔层数据独立保存。战斗仍由服务端根据已保存的队伍、培养数据和随机数结算。具体依赖见[后端接入说明](../../backend/INTEGRATION.md)。

本次记录覆盖工作区代码与临时数据库。文档截图和校验数据位于 `docs/pr-battle-cultivation/data/`，游戏发布包按项目发布清单生成。

## 7. 复跑重点检查

以下命令从仓库根目录运行。首条命令核对目录同步、Python 测试和发布文件。第二条运行当前版本的战斗、试炼塔和章节专项回归。第 2 节的跨项目对照另需对应 SHA256 的参考运行文件。

```sh
python scripts/test-release.py --all

sh scripts/build-half-cpu.sh --run --rm -v "$PWD:/game:ro" -w /game \
  node:24-bookworm-slim node --v8-pool-size=1 --test --test-concurrency=1 \
  tests/battle-source-sync-check.js tests/tower-runtime-check.js tests/migration-check.js
```

界面用例需要仓库的 Node 依赖。[浏览器交互脚本](../../tests/formation-cultivation-browser.cjs)另需 Playwright 和 Edge，默认使用 `msedge` 通道，覆盖 390 × 844、1,440 × 900、844 × 390 三种视口。

```sh
sh scripts/build-half-cpu.sh --run --rm -v "$PWD:/game:ro" -w /game \
  node:24-bookworm-slim node --v8-pool-size=1 --test --test-concurrency=1 \
  tests/formation-cultivation-reference-check.js tests/artifact-controls-check.js

node tests/formation-cultivation-browser.cjs
```

Go 测试在配好游戏模型、控制器和临时数据库的宿主测试镜像中执行。由共享限额脚本串行启动前台容器，向容器传入测试数据库环境变量。下列命令使用宿主模块根目录作为工作目录，`TEST_IMAGE` 指向该测试镜像。

```sh
sh scripts/build-half-cpu.sh --run --rm -e GOMAXPROCS=1 \
  -e GACHA_REQUIRE_DB_MATRIX=1 -e TEST_MYSQL_DSN -e TEST_POSTGRES_DSN \
  "$TEST_IMAGE" go test -p 1 -parallel 1 -count=1 ./model \
  -run 'TestGacha(RoleAwakening|ArtifactRebirth|CardRebirth|WishRarityAndExistingTargets|AuthorityDatabaseMatrix)'
```
