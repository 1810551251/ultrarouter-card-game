# 每日签到、金币十连与公会树｜合并验证记录

2026-12-17 在本地工作区完成定向回归，基线为 `fecb3de6051c6b8f364c16afc51cd8c28db6a1b5`。本页记录本次实际运行的测试和浏览器操作，范围不包含全量 CI 或线上部署。返回 [更新公告](README.md)。

## 1. 结果与计数

| 检查 | 结果 | 核对依据 |
| --- | --- | --- |
| Node.js 24 | 29 个文件，446 通过，0 失败、0 跳过 | [测试文件清单](data/validation.json) 中的 `frontend.files` |
| Go 1.25 模型测试 | 20 个顶层测试，含子测试共 25 个节点通过 | `model.topLevel` 与 `model.filter` |
| SQLite 3.41.2 | 13 项场景通过 | `database.engines.sqlite` |
| MySQL 8.4.13 | 13 项场景通过 | `database.engines.mysql` |
| PostgreSQL 16.16 | 13 项场景通过 | `database.engines.postgres` |
| 前端资源 | 27 个变更脚本和样式的引用版本均与内容匹配 | `index.html` 中的版本取统一换行后 SHA-256 的前 12 位 |
| 目录与发布范围 | 数据同步检查通过，4,940 个发布文件通过扫描 | `sync-catalog.py --check` 和 `audit-release.py` |
| GitHub Pages | 16 个 PNG 链接均能下载，类型、文件摘要与清单相符 | [截图地址、尺寸和 SHA-256](data/screenshots.json) |

三库共运行 39 项场景，每库另含 2 个嵌套子测试。加上 3 个数据库父节点及 1 个矩阵根节点，共 49 个通过节点。两轮 Go 测试均为 0 失败、0 跳过。筛选范围命中 `model` 包，`controller` 包没有匹配的独立测试。

## 2. 经济与存档

| 功能 | 检查方法与结果 |
| --- | --- |
| 金币十连 | 遍历服务端全部 100 个概率取值和档内候选，B、A、R、S 分别占 55、38、5、2 个取值。每位候选品质与命中档一致，且属于常驻召唤来源。拒绝金币单抽。 |
| 两套十连 | 零招募券可用金币十连，原十连仍要求足额金币与 10 张券。金币十连不改变招募券保底与积分。重复提交同一请求只结算一次。 |
| 签到 | 检查奖励区间首尾、暴击边界、北京时间零点、闰日、跨月、库存已满、过期日期、重复领取及请求重放。复测时补齐了测试存档中的招募券与邮箱初始化。 |
| 周三返还 | 连续消费 45 和 1 金币，合计返还 23。周三十连支出 10,000，净支出 5,000。跨日归零。抽奖只按实际费用计算一次，重生使用扣除返还后的培养投入。 |
| 卡牌商店 | 检查每期 14 位不同伙伴、品质范围、强者世界来源排除、每份 5 枚碎片和限购。旧货架升级与付费刷新后，过期的货架报价失效。 |
| 批量购买 | 单买和批量共享限购。验证库存、余额、资源上限、并发购买与请求重放，失败时整笔回滚。 |
| 培养与布阵 | 比较当前编队、战力、品质、星级的排序优先级，检查不同初始星级的首次升星费用。关闭跳过布阵后，点击挑战先显示确认出战页面。 |

## 3. 公会与阵容可见性

1. 新建公会默认直接入会。旧存档的 `manual_approval` 缺省为 `false`，无需批量改写存档。只有会长能切换审批方式。手动审批下，普通成员看不到待审名单，也无法调用审核操作。
2. 长老可修改公告、拒绝和同意申请。更改审批方式、修改公开招募、移出成员均被拒绝。长老降为普通成员后，旧页面提交的审核也被拒绝。
3. 同一玩家不能重复递交申请。撤回后再申请，旧申请编号无法审批新申请。切回自动审批后，原待审申请仍可处理，新玩家直接加入。相同审核请求重放不会重复加入。
4. 公会树覆盖解锁等级、三档费用与属性、当天次数、航绩和个人贡献。验证跨天、退出公会后的属性失效，以及已锁定参战快照的稳定性。每届首次报名贡献只发一次。
5. 公会战编辑区和替补显示本人角色的实际星级，包括 12 星。报名名单按用户 ID 识别本人，即使同名也不会混淆。公开阵容提供伙伴 ID，完整战斗队伍字段不参与公开序列化。

在同一个浏览器会话中，让本人和队友使用相同的六名伙伴，依次点击两行的「阵容」。本人弹窗包含 6 个星级标签，队友弹窗包含 0 个。两张截图可直接对照 [本人阵容](https://1810551251.github.io/ultrarouter-card-game-screenshots/checkin-guild-tree-20261217/12-own-squad.png) 和 [队友阵容](https://1810551251.github.io/ultrarouter-card-game-screenshots/checkin-guild-tree-20261217/13-other-squad.png)。

## 4. 浏览器与移动端

使用 Chromium 加载本地游戏 HTML、脚本、样式和图片，以模拟存档驱动界面。浏览器检查按钮、提交参数、布局和可见性。扣款、发奖、权限与持久化由上面的模型和数据库测试单独验证。

| 视口 | 签到面板可用宽度 | 内容宽度 | 操作结果 |
| --- | ---: | ---: | --- |
| 320 × 568 | 255 px | 255 px | 无水平溢出，可纵向滚动查看面板下部 |
| 390 × 844 | 321 px | 321 px | 宝箱可打开，领取后打勾并展示所得 |
| 1366 × 830 | 454 px | 454 px | 可从首页打开签到，关闭后可进入邮箱兑换页 |

零招募券时，招募券十连禁用，金币十连提交 `gacha` 动作，参数为 `count=10`、`choice=gold`。长老在手机上可看到每位申请者及其同意、拒绝按钮。

| 零招募券的常驻召唤 | 长老审核申请 |
| --- | --- |
| ![零招募券时可使用金币十连](https://1810551251.github.io/ultrarouter-card-game-screenshots/checkin-guild-tree-20261217/05-summon-no-permits.png) | ![手机上的长老审核列表](https://1810551251.github.io/ultrarouter-card-game-screenshots/checkin-guild-tree-20261217/16-elder-mobile.png) |

![手机上的公会树浇灌面板和三档收益](https://1810551251.github.io/ultrarouter-card-game-screenshots/checkin-guild-tree-20261217/11-guild-tree.png)

## 5. 复跑方法

在仓库根目录执行数据与发布范围检查。

```sh
python3 scripts/sync-catalog.py --check
python3 scripts/audit-release.py
git diff --check
```

服务端复跑可使用仓库的 [隔离宿主脚本](../../tests/database/run.sh)。准备符合脚本依赖的测试镜像，设置 `TEST_IMAGE`，并将 `OUT` 指向全新的临时输出目录的绝对路径。脚本在隔离容器内初始化测试库。下面仅运行候选版本，分两次读取 [测试数据](data/validation.json) 中的筛选表达式。末尾单独导出前端经济测试依赖的航海目录，导出操作不计入上表。

```sh
set -eu
report=docs/pr-checkin-guild-tree/data/validation.json
for group in model database catalog
do
  if [ "$group" = catalog ]; then
    filter='^TestGachaHighSeasExportCatalog$'
  else
    filter=$(python3 -c 'import json,sys; print(json.load(open(sys.argv[1]))[sys.argv[2]]["filter"])' "$report" "$group")
  fi
  mkdir -p "$OUT/$group"
  sh scripts/build-half-cpu.sh --run --rm -e GOMAXPROCS=1 \
    -e GACHA_REVIEW_PHASES=candidate -e GACHA_REVIEW_TESTS_ONLY=1 \
    -e GACHA_REVIEW_TEST_FILTER="$filter" -e GACHA_HIGH_SEAS_SEEDS=3 \
    -v "$PWD:/game:ro" -v "$OUT/$group:/out" "$TEST_IMAGE" \
    sh /game/tests/database/run.sh /game /game /out
done
```

在已按仓库锁文件安装前端测试依赖的工作区运行下列命令。`GACHA_VOYAGE_CATALOG` 使用上一步导出的目录。所有测试容器通过同一半核包装脚本串行运行。

```sh
set -eu
report=docs/pr-checkin-guild-tree/data/validation.json
files=$(python3 -c 'import json,sys; print(*json.load(open(sys.argv[1]))["frontend"]["files"])' "$report")
sh scripts/build-half-cpu.sh --run --rm -v "$PWD:/game:ro" -w /game \
  -v "$OUT/catalog:/out:ro" -e GACHA_VOYAGE_CATALOG=/out/voyage-catalog.json \
  node:24-bookworm-slim node --v8-pool-size=1 --max-old-space-size=1450 \
  --test --test-concurrency=1 $files
```

项目只发布游戏源码与资源。本目录保留说明、筛选条件、结果汇总及图片清单。浏览器截图托管于 [独立图床](https://github.com/1810551251/ultrarouter-card-game-screenshots/tree/7b4ca674ab88776f8eb1484f349fd97397cc37af/checkin-guild-tree-20261217)，没有将模拟存档、临时数据库或宿主配置加入游戏包。
