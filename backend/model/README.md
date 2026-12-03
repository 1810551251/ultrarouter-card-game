# 游戏 model 包维护说明

这里是宿主 `model` 包的游戏扩展，不是独立 Go module。数据库连接、用户与钱包、事务锁和缓存接口来自宿主；不能仅把 Go 文件搬进子目录，否则会变成不同包并失去这些接口。业务文件继续使用 `package model`，按职责拆分并保留原导出函数、数据库表名、字段标签、事务顺序与错误值。

| 文件 | 职责 |
| --- | --- |
| `gacha_models.go` | 玩家、幂等动作凭证、副本凭证、倍率卡、每日记录，以及跨数据库文档类型 |
| `gacha_state.go` | 存档结构、初始状态、编队整理、自然恢复 |
| `gacha_catalog.go` | 战斗与单位目录结构、嵌入目录和查询 |
| `gacha_protocol.go` | 动作意图、回执和副本快照结构 |
| `gacha_errors.go` | 核心游戏错误 |
| `gacha_repository.go` | 玩家读写、事务重试、幂等回执 |
| `gacha_random.go` | 服务端随机工具 |
| `gacha_actions.go` | 动作输入校验和事务内分发 |
| `gacha_runs.go` | 副本签发、每日记录、客户端可读副本视图 |
| `gacha_rewards.go` | 服务端战斗奖励计算 |
| `gacha_settlement.go` | 副本结算与离线结算任务 |
| `gacha.go` | 档案汇总、站点倍率卡仓库与效果 |
| `gacha_<玩法>.go` / `*_test.go` | 各玩法规则与对应回归测试 |
| `catalogs/` | 只读 JSON 规则目录，由 `go:embed catalogs/…` 嵌入 |

接入时复制白名单中的 Go 文件及完整的 `catalogs/` 到宿主 `model/`，保持 `model/catalogs/` 相对路径。用这一版替换旧游戏文件集：原 `gacha_game.go` 已拆开，不能与新文件共存，否则会重复声明。先备份并比较宿主文件哈希，避免覆盖宿主独有修改。宿主账号平台源码不在发布范围内。

新增配置放入 `catalogs/`，同时登记 `scripts/audit-release.py` 的逐文件白名单。角色定义仍以 `content/` 为维护源，通过 `npm run catalog:sync` 生成 `catalogs/gacha_catalog.json` 和前端数据。

这是源文件职责拆分，不包含数据库迁移。Go 编译、单元测试和数据库验收必须在兼容的一次性宿主内，通过 `scripts/build-half-cpu.sh --run` 使用硬 CPU 限额；数据库行为变化还需要 SQLite、MySQL、PostgreSQL 覆盖。没有兼容宿主时，不把源文件检查称作后端集成测试。
