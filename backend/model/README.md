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

Go 编译、单元测试和数据库验收必须在兼容的一次性宿主内，通过 `scripts/build-half-cpu.sh --run` 使用硬 CPU 限额；数据库行为变化还需要 SQLite、MySQL、PostgreSQL 覆盖。没有兼容宿主时，不把源文件检查称作后端集成测试。

战力版本为 12。按最终属性计算输出、生存、先手和辅助，再分别对数压缩并相加。宿主沿用带 revision 校验的 `InitializeGachaPower` 回填派生索引。版本 11 及更早的冻结阵容保留历史升星规则，但旧品质装备同样只计基础属性，不转换成新品质。

`scripts/sync-catalog.py` 按角色定位、攻击方式和技能生成 `catalogs/gacha_cultivation.json` 的 `star_growth.routes`。可在卡牌定义中用 `starRoute` 明确配置从初始星级的下一星到 12 星的完整数组，每项如 `{"star":2,"stat":"spAtk","percent":5}`。单星解锁 1–9%，同属性累加。星级不再乘算经验、努力值、装备、天赋或突破价格。旧倍率表只用于历史快照。

星辉、天启、太初的原档位分别由曜光、神谕、创世继承。旧档 `flat_only` 保留旧标识、库存和培养进度，基础 3/5/7，每级、每阶各 +1，不参加套装、共鸣、特殊培养或战斗触发；旧箱仍开旧件。新箱和 `all_card_choice_chest` 可单独配置发放。`sr_choice_chest` 和 `ssr_choice_chest` 限 c 系列；常驻积分箱为独立道具。

金币新增收支按 `gachaGoldUnit` 放大 1,000,000 倍，使用 64 位宿主。旧余额、历史实付和已生成邮件不追溯换算。规则和兑换码的金币用原单位配置，在加载或结算时只换算一次；道具图鉴 `gold_value` 直接使用实际金额。

## 限量码和在线礼包

宿主迁移需包含 `GachaLimitedStock` 表和 `GachaPlayer.OnlineMillis` 列，见 `../integration/gacha-database.go.example`。每日在线时长按北京时间重置，只累计不超过 90 秒的相邻服务端在线记录。领取记录随每日存档保存。

普通码不变。全服抢红包独立配置在 `catalogs/gacha_limited_codes.json`，默认 `[]`。仅示例，勿直接发布：

```json
[{"id":"new-year-2027","code":"EXAMPLE-ONLY","starts":"2027-01-01","ends":"2027-01-03","stock":1,"resources":{"chip_choice_chest_genesis":1}}]
```

日期含首尾两天（北京时间）。每账号每活动一次，`stock` 为全服总份数，设为 1 即先到先得。`id` 关联库存和领取历史，不得用于另一活动。码不区分大小写，不得与其他码重复。只在受控构建环境填写活动码，所有实例使用同一数据库和相同配置，修改内嵌配置后重新构建后端。
