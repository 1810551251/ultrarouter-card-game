# 背包、角色培养、试炼之塔与固定碎片：验证记录

验证日期：2026-12-09（北京时间）。以下第 1—6 节记录开发阶段的验证结果；提交分支的复验结果见第 7 节。图床截图仅上传及核对哈希与 HTTP 状态，未打开或视觉分析图片。

## 1. 执行结果与证据

| 检查 | 结果 | 证据 |
| --- | --- | --- |
| 背包、培养、试炼定向 Node 测试 | 112 通过，0 失败，0 跳过 | [module-tests.txt](data/module-tests.txt) |
| 导航、布局、选择器、图鉴、副本与固定碎片 | 61 通过，0 失败，0 跳过 | [integration-tests.txt](data/integration-tests.txt) |
| 测试选择器最终复验 | 5 通过，0 失败，0 跳过；包含无需 git 的手动全量入口 | [selection-tests.txt](data/selection-tests.txt) |
| Python 发布隐私、一次性宿主装配、检查选择器 | 分别 20、1、4 通过，共 25 项 | [release-checks.txt](data/release-checks.txt) |
| 目录同步 | `sync-catalog.py --check` 通过 | 同上 |
| 发布内容审计 | 1,782 个发布文件通过；保留 4 个既有审核匹配项 | [release-audit.txt](data/release-audit.txt) |
| Edge DOM 与交互 | 5 种尺寸、104 次区域边界检查，0 页面运行错误 | [browser-interactions.json](data/browser-interactions.json) |
| 字体遮挡与按钮可操作区域 | 523 次可见按钮文字边界检查、491 次点击位置命中检查；0 越界、0 被其他元素覆盖 | 同上 |
| 参考素材 | 46 个文件与导入时的 SHA256 一致 | [reference-assets.json](data/reference-assets.json) |
| 配置与样式 | Workflow YAML 和四个迁入／集成样式表解析通过 | [validation-summary.json](data/validation-summary.json) |
| Go 固定掉落测试 | 已编写，**未执行**：本机 Docker Linux 引擎不可连接，WSL 未安装 | 见第 5 节 |

选择器最终复验与集成测试存在重复用例，不将各行计数直接相加作为独立场景数。发布审计中的私人标记配置未提供，因此本次私人标记检查数量为 0；这不影响通用敏感内容扫描。

## 2. 页面与交互

尺寸覆盖 **1440×900、768×1024、390×844、844×390、320×640**。使用合成账号和本地回执桩，所有外部请求与图片请求均被阻断；最终运行阻断 2,138 次图片请求，未打开或视觉分析任何图片。

| 模块 | 覆盖内容 |
| --- | --- |
| 背包 | 六分类、补给筛选、详情、数量步进与滑块联动、批量请求顺序、重复点击、失败停止、离页与账号边界 |
| 培养 | 13 个分页、顶部装配与物资子弹窗、关闭子弹窗留在培养舱、避免无效数值、五种尺寸下的布局 |
| 试炼 | 誓约与路线卡、内联确认及取消、窄屏筹备抽屉、历史宝箱、商店、排名面板 |
| 固定碎片 | 187 个有效掉落 ID、109 名可刷角色全覆盖、排除限定来源、SR／SSR 开放门槛、图鉴只列精确匹配关卡 |
| 图鉴定位 | 原主线、困难、噩梦和裂隙等级档直接定位；锁定关卡展示解锁要求，不发挑战或领奖请求 |

这些结果证明对应代码路径、DOM 布局及模拟交互通过，不代表真实线上数据库或奖励事务已经验证，也不代表像素级视觉一致性。

## 3. 字体遮挡操作按钮修复

窄屏装备页改为单列，强化预测与标题行允许换行，数值区域允许合理断行，操作按钮使用自适应高度、最小 44px 高度和完整行高，避免长说明挤占后续按钮位置。

文字检查使用浏览器 `Range.getClientRects()` 比较按钮文字与按钮矩形；点击位置检查先计算父滚动区域的可见范围，再使用 `elementFromPoint()` 确认点击位置命中按钮或其子元素。最终检查未发现越界或遮挡。

按用户后续要求保存了修复后截图：[桌面](https://1810551251.github.io/ultrarouter-card-game-screenshots/bag-cultivation-tower-ui-20261209/button-text-fixed-1440.png)、[手机](https://1810551251.github.io/ultrarouter-card-game-screenshots/bag-cultivation-tower-ui-20261209/button-text-fixed-390.png)。截图使用合成账号并阻断图片素材，只作为文字／按钮位置证据；未对截图进行视觉分析，未将修复后截图标注为修复前现场。

## 4. 副本固定碎片

服务端使用显式配置 `backend/model/catalogs/gacha_voyage_shards.json`，覆盖 12 个原主线关卡、115 个困难／噩梦关卡和 60 个元素裂隙档位。主线与裂隙每次 1 枚；困难／噩梦一般为 1 枚，第五章起的末关分别为 2／3 枚，合并原末关固定奖励，避免重复发放。

通关与扫荡都调用固定角色发放逻辑；扫荡数量只放大该角色的数量，不重新抽取角色。旧的稀有度池字段和奖励随机选人分支已移除。固定表覆盖原有 109 名可刷角色，不自动将商店或活动限定角色加入副本。

图鉴和培养缺料来源读取服务端 `card_shard_drops`，并保留旧服务端明确 `prize` 中的定向碎片展示；不再根据稀有度推测来源。具体配置见 [固定掉落表](data/fixed-shard-drops.csv)。

新增 Go 用例检查固定角色与数量、连续领取的一致性、三次扫荡的数量倍率、来源边界、容量不足不增加碎片、无效次数和失败不领奖。由于第 5 节的环境限制，这些 Go 用例尚无执行结果；前端测试不会替代其结果。

## 5. 复跑与限制

日常使用按改动选择的入口，不默认执行全部检查：

```sh
npm run test:plan
npm test
npm run test:release
```

本次定向回归：

```sh
npm run test:module-ui
node --v8-pool-size=1 --test --test-concurrency=1 tests/navigation-check.js tests/layout-check.js tests/test-selection-check.js tests/voyage-check.js tests/codex-check.js tests/voyage-shards-check.js
```

手动完整非战斗 UI 检查使用 `npm run test:all-ui`；完整发布检查使用 `npm run test:all-release`。GitHub push／PR 通过同一选择器传入 UI 差异文件列表，并自动执行 `consolidated-database`。数据库 job 包含三种真实数据库、固定碎片规则、旧版数据生成与同库升级验证；独立战斗／平衡套件和经济模拟后续任务不加入该 job。下方命令仍可用于兼容宿主上的固定碎片定向复跑。

浏览器复跑需要本机可用的 Playwright Core 和 Edge。在 PowerShell 指定模块路径：

```powershell
$env:PLAYWRIGHT_MODULE = Join-Path (Get-Location) '.local/ui-tools/node_modules/playwright-core'
$env:UI_SCREENSHOTS = '1'
node tests/three-module-ui-browser.cjs
```

`UI_SCREENSHOTS=1` 只保存修复场景截图，不读取截图；关闭此变量时仅做 DOM／交互验收。测试脚本始终阻断图片请求。

Go 检查仍需在兼容的 Linux 一次性宿主内执行。本机探测到 Docker 客户端，但无法连接 Docker Linux 引擎；WSL 未安装。没有绕过仓库 CPU 硬限制在 Windows 宿主直接编译 Go，也没有将未执行写成通过。可在具备 Docker 的构建机运行下列定向命令：

```sh
mkdir -p .local/fixed-shard-evidence
sh scripts/build-half-cpu.sh --run --rm -e GOMAXPROCS=1 \
  -e GACHA_REVIEW_PHASES=candidate -e GACHA_REVIEW_TESTS_ONLY=1 \
  -e 'GACHA_REVIEW_TEST_FILTER=^TestGacha(FixedVoyageShards|FixedVoyageShardFailureDoesNotGrant|EveryHardNightmareStageAwardsFarmableCardShards)$' \
  -v "$PWD:/src:ro" -v "$PWD/.local/fixed-shard-evidence:/out" \
  ubuntu:24.04 sh /src/tests/database/ci.sh
```

该命令只执行命名的掉落用例；沿用项目的一次性宿主与共享半 CPU wrapper，不自动追加战斗模拟、全套 Go 测试或同库升级实验。

## 6. 发布边界与源码核对

UI 部分为静态资源；固定碎片逻辑需要后端配套发布。没有变更数据库结构，没有引入本地存档信任，也没有导入参考页的演示结算、免费补货或演示战斗引擎。

[本次源码哈希](data/source-hashes.json)记录本次相关文件，[验证汇总](data/validation-summary.json)记录统计与未执行项。发布审计继续限制游戏源码范围。公会功能由 #15 的原始提交整合进入本分支，其专项验证另见 [公会验证记录](../pr-guild-ui/VALIDATION.md)。## 7. #16 整合提交前复验发布分支在 #15 的原始提交上整合本次修改，保留其完整历史。**直接合并 #16 即可，无需再单独合并 #15。** 以下检查在独立提交工作树执行，以 `origin/main` 为比较基线，使用与 GitHub Actions 相同的改动选择器。| 检查 | 结果 | 证据 || --- | --- | --- || 受影响的前端 UI 检查，含公会及本次三个模块 | 241 通过，0 失败，0 跳过 | [publication-ui-tests.txt](data/publication-ui-tests.txt) || 发布隐私、一次性宿主装配、选择器 | 分别 19、1、4 项通过，共 24 项 | [publication-release-checks.txt](data/publication-release-checks.txt) || 目录同步与发布审计 | 1,780 个发布文件通过；4 个已审核匹配项 | 同上 || 两张截图的独立图床链接 | HTTP 200、`image/png`；上传前后 SHA256 一致 | [image-links.json](data/image-links.json) |本节记录本次提交分支的实际执行结果；前文为开发阶段记录，测试数量不合并统计。源码哈希已更新为本次提交文件的 LF 规范化内容，兼容 Git 的跨平台换行转换。没有读取或视觉分析图片；本次复验未重跑浏览器场景和 Go 后端测试，后端环境限制仍见第 5 节。
