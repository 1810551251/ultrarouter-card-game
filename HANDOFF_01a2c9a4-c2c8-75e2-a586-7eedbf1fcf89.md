## 1. 当前总目标与验收标准

仅在本地修复公会战每周自动开赛与故障后的续赛，离线模拟连续多周。恢复常驻召唤的纯金币十连，最高 S，免招募券。常驻及世界池抽到 SSR 整卡时依次全屏展示，玩家点击继续才展示下一张或完整结果。已拥有的整卡按合成所需碎片数返还。用户只授权仓库内修改、离线模拟和限额验证，禁止生产访问、部署、推送或另起接力。

## 2. 已完成改动清单

本任务基线 ba6571dc 与本轮开始的 3ee7a8c1 树一致。18 个任务文件均未提交，清单和 SHA256 留在忽略目录 .tmp/gw-01a2c98a/verified-files.txt。其他任务的文件不纳入本次工作。

- backend/integration/gacha-ladder-worker.go.example 在 RunGachaLadderWorker 中启动独立串行 RunGachaGuildWarWorker，启动即检查，每 5 秒再检查。backend/model/gacha_guild_war_tournament.go 让小时清理独立于结算，战斗忙时对该场用原种子重试一次，仍失败整波不判负，保留首个错误和届次、轮槽波次、配对，供后续重试。backend/model/gacha_guild_war_test.go 增加 TestGuildWarWeeklyRecovery。backend/INTEGRATION.md 说明恢复与抽卡规则。
- backend/model/gacha_card_exchange.go、gacha_world.go 共用授权后整卡发放，重复按稀有度 ShardToUnlock，B/A/R/S 各 20，SR 50，SSR 80。世界池 Results 仅包含整卡，限定碎片保留在 Drops。旧副本仍可手动按合成量分解。gacha_card_exchange_test.go 和 gacha_world_test.go 覆盖碎片与概率边界，另核实并修正两项基线测试的旧金币样例及周收益预期，未改经济参数。
- frontend/css/features/astral-hall.css 将金币十连置于三列主按钮，加入全屏星轨、金色 SSR 与角色立绘效果。frontend/js/shared/ui-sequences.js 按顺序等待确认，阻止 Esc 跳过及通用奖励弹窗抢先出现。frontend/js/shared/ui.js 和 frontend/js/features/activities/world.js 覆盖常驻、世界池与重试。frontend/js/features/activities/adventure.js、collection/card-exchange.js、progression/workshop.js 的预览与服务器一致。index.html 已刷新七个资源哈希。tests/summon-reference-check.js、tests/stage3-check.js 覆盖免券、结果顺序、重试、账号边界。

## 3. 已运行验证与真实结果

以下临时文件均在忽略目录 .tmp/gw-01a2c98a 下，测试从仓库根目录执行 powershell.exe -NoProfile -ExecutionPolicy Bypass -File .tmp/gw-01a2c98a/run.ps1 -Task 任务名，三库任务追加 -Matrix。使用与 scripts/build-half-cpu.sh 除换行外一致的 wrapper.sh 和 --run 共享锁及 CPU 硬限额，Go 使用 GOMAXPROCS=1 和 go test -p 1 -parallel 1。不要打印运行配置。

- 上段 probe.log 记录 edfeb500 旧版合法未选奇物槽触发连续三次战斗服务报错，比赛 active、战报 0。基线已有 battleEquipment 对未选槽的合法转换。只确认可复现的一种旧版故障，不能据此判定线上根因。
- combo -Matrix 复测概率边界已通过。baseline 使用干净基线复现两项旧测试失败。按实际第 2 版金币换算样例 500 万除 1 万为 500，双榜第一每周 56 张券加箱子 12 张，共 68 抽，限定碎片期望 54 + 80 + 68 × 18% = 146.24，改成明确校验各档抽数和期望。
- verify -Matrix 返回 0。SQLite、MySQL、PostgreSQL 各模拟 2026-12-28 至 2027-02-01 六周，覆盖忙拒绝、延误、重复调度、清理，均留下 12 排名、12 份资源岛和最近三届回放。三库公会战、世界池、金币抽卡及幂等测试通过。10 万次世界池模拟 17983 限定碎片，82017 普通整卡。两份旧 SQLite 库各取副本测试未开赛及已锁队卡住，TestResumeLegacy 与 TestStartupDuringPausedPurge 均约 5 秒自动结算，后者使用总调度器且故意卡住清理，队伍保持不变，未通过游戏请求触发。
- UI 初测补齐旧测试对 SSR 的确认动作，ui3 复现通用收获弹窗提前出现及世界池重试缺失特效。修复后 ui4 通过 158 项。node .tmp/gw-01a2c98a/verify-ui.cjs 使用本地 Edge、模拟 Store 和真实奖励弹窗，1440×900、390×844、844×390 均验证 0 券金币十连、Esc 不跳过、两次点击后显示十张，浏览器无脚本错误。截图为 ssr-verified-*.png、gold-verified-*.png。gofmt -l、git -c core.safecrlf=false diff --check 及七个前端资源的原始字节哈希检查通过。

- 最终 isolated -Matrix 返回 0。以 3ee7a8c1 干净归档为底，仅叠加本任务七个后端源码和测试文件。isolated-matrix.log、isolated-go.log、isolated-startup.log 均通过，三库各六周和暂停清理时两份旧库自动恢复均通过。18 份本任务文件与验证前哈希一致，限定文件 git diff --check 通过。所有本任务测试进程已退出。

## 4. 未完成事项与下一步第一条指令

1. 本地验收完成，无需续做。线上故障原因和宿主注册情况未知。若以后另行授权上线，需要同步游戏前端、后端模型、原生战斗适配和 worker 集成，在迁移后只启动一次 RunGachaLadderWorker，无需清档或重新报名。本次未连接线上、未部署、未推送。

## 5. 关键约束与已排雷结论

保留指定旧交接单和其他开发任务，遇同文件冲突保留现场并报告。禁止提交交接文件、暴露凭据、接触宿主源码及生产环境、导入本地存档或更改发布清单。后端和重测试必须使用半 CPU 硬限额串行执行。前端现有角色图和 CSS 足够，无需生图。受管模式只记录本任务，不执行 queue。
