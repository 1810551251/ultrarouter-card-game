"""Render measured guild fights and explicitly limited weekly projections.

Usage: python summarize-guild-raid.py /external/final-verified/db output.md
No combat is run. JSON projections are independently recomputed before use.
"""
from collections import Counter
import hashlib
import json
import math
from pathlib import Path
from statistics import mean
import sys


def run():
    source, output = (Path(value).resolve() for value in sys.argv[1:])
    names = ("guild-raid-matrix.json", "guild-raid-metadata.json", "guild-raid-v4-catalog.json")
    raw = {name: (source / name).read_bytes() for name in names}
    rows, metadata, catalog = (json.loads(raw[name]) for name in names)
    rules = {rule["stage"]: rule for rule in catalog["stages"]}
    stages, levels, teams = catalog["stage_order"], metadata["levels"], sorted(metadata["formations"])
    seeds, start = metadata["seeds"], metadata["seed_start"]
    assert metadata["stage_order"] == stages and metadata["source_sha256"] == catalog["source_sha256"]
    assert len(stages) == len(rules) == 10 and len(levels) == 5 and len(teams) == 2
    assert len(rows) == metadata["groups"] == len(stages) * len(levels) * len(teams)
    expected = {(stage, level, team) for stage in stages for level in levels for team in teams}
    actual = {(row["stage"], row["card_and_captain_level"], row["formation"]) for row in rows}
    assert actual == expected and len(actual) == len(rows)
    effects = ("silence", "armor_break", "slow", "venom")
    summary_rows = []
    for row in rows:
        rule, fights = rules[row["stage"]], row["fights"]
        assert len(fights) == seeds and [fight["seed"] for fight in fights] == list(range(start, start + seeds))
        assert row["required_guild_level"] == rule["required_level"]
        assert row["boss_hp"] == rule["max_hp"] and row["boss_attack"] == rule["attack"] and row["boss_defense"] == rule["defense"]
        for fight in fights:
            assert 0 <= fight["damage"] <= rule["max_hp"] and fight["damage"] == rule["max_hp"] - fight["boss_final_hp"]
            assert fight["win"] == (fight["boss_final_hp"] == 0)
            assert 0 <= fight["survivors"] <= 6 and 1 <= fight["rounds"] <= 20 and fight["max_impact_damage"] >= 0
            assert set(fight["affliction_snapshot_counts"]) <= set(effects)
            assert all(value >= 0 for value in fight["affliction_snapshot_counts"].values())
        damage, best = mean(fight["damage"] for fight in fights), max(fight["damage"] for fight in fights)
        assert len(row["weekly_projections"]) == 10
        for guild_level, projection in enumerate(row["weekly_projections"], 1):
            members = 10 + (guild_level - 1) * 5
            attempts = members * catalog["weekly_attempts_per_member"]
            assert projection["guild_level"] == guild_level and projection["members"] == members
            assert projection["unlocked"] == (guild_level >= rule["required_level"])
            assert projection["all_week_attempts_focused_on_this_boss"] == attempts
            assert math.isclose(projection["mean_damage_repeat_projection"], damage * attempts, abs_tol=1e-8)
            assert projection["observed_best_repeat_projection"] == best * attempts
            assert projection["mean_projection_reaches_boss_hp"] == (damage * attempts >= rule["max_hp"])
            assert projection["observed_best_projection_reaches_boss_hp"] == (best * attempts >= rule["max_hp"])
            assert projection["cannot_accumulate_damage_across_weeks"]
            if damage:
                assert math.isclose(projection["equivalent_weeks_without_reset"], rule["max_hp"] / (damage * attempts))
            else:
                assert projection["equivalent_weeks_without_reset"] is None
        unlock = row["weekly_projections"][rule["required_level"] - 1]
        cap = row["weekly_projections"][-1]
        summary_rows.append({
            "stage": row["stage"], "required_guild_level": rule["required_level"],
            "formation": row["formation"], "card_and_captain_level": row["card_and_captain_level"],
            "power": row["power"], "samples": seeds, "mean_damage": damage,
            "min_damage": min(fight["damage"] for fight in fights), "max_damage": best,
            "mean_rounds": mean(fight["rounds"] for fight in fights),
            "mean_survivors": mean(fight["survivors"] for fight in fights),
            "wins": sum(fight["win"] for fight in fights),
            "zero_damage": sum(fight["damage"] == 0 for fight in fights),
            "timed_out": sum(fight["timed_out"] for fight in fights),
            "all_dead": sum(fight["survivors"] == 0 for fight in fights),
            "unlock_capacity_mean_hp_ratio": unlock["mean_damage_repeat_projection"] / rule["max_hp"],
            "unlock_capacity_best_hp_ratio": unlock["observed_best_repeat_projection"] / rule["max_hp"],
            "capacity55_mean_hp_ratio": cap["mean_damage_repeat_projection"] / rule["max_hp"],
            "capacity55_best_hp_ratio": cap["observed_best_repeat_projection"] / rule["max_hp"],
            "affliction_snapshot_counts": dict(sum((Counter(fight["affliction_snapshot_counts"]) for fight in fights), Counter())),
            "fights_with_affliction": {effect: sum(fight["affliction_snapshot_counts"].get(effect, 0) > 0 for fight in fights) for effect in effects},
        })
    fights = [fight for row in rows for fight in row["fights"]]
    assert len(fights) == metadata["fights"]
    snapshots = sum((Counter(fight["affliction_snapshot_counts"]) for fight in fights), Counter())
    totals = {
        "fights": len(fights), "wins": sum(fight["win"] for fight in fights),
        "timed_out": sum(fight["timed_out"] for fight in fights),
        "all_dead": sum(fight["survivors"] == 0 for fight in fights),
        "zero_damage": sum(fight["damage"] == 0 for fight in fights),
        "unlock_capacity_mean_reaches_hp_groups": sum(row["unlock_capacity_mean_hp_ratio"] >= 1 for row in summary_rows),
        "unlock_capacity_best_reaches_hp_groups": sum(row["unlock_capacity_best_hp_ratio"] >= 1 for row in summary_rows),
        "capacity55_mean_reaches_hp_groups": sum(row["capacity55_mean_hp_ratio"] >= 1 for row in summary_rows),
        "capacity55_best_reaches_hp_groups": sum(row["capacity55_best_hp_ratio"] >= 1 for row in summary_rows),
        "affliction_snapshot_counts": dict(snapshots),
        "fights_with_affliction": {effect: sum(fight["affliction_snapshot_counts"].get(effect, 0) > 0 for fight in fights) for effect in effects},
    }
    hashes = {name: hashlib.sha256(value).hexdigest() for name, value in raw.items()}
    report = {"status": "historical_all_stats20_control_not_legal_player_roster",
              "validation_limit": "Missing awakening branches; original fixtures passed build validation only. This is not a final legal player difficulty or continuous weekly-clear result.",
              "artifacts_sha256": hashes, "metadata": metadata, "totals": totals, "groups": summary_rows}
    output.with_suffix(".json").write_text(json.dumps(report, ensure_ascii=False, indent=2) + "\n", encoding="utf-8")
    lines = [
        "# 公会十级副本：旧 20 倍全属性控制组", "",
        f"本报告保留早期候选的 {len(fights):,} 场生产战斗引擎结果，仅用于回溯数值问题。"
        "该批首领生命、攻击、防御均为旧基线的 20 倍，先于后续生命 20 倍、攻防 2 倍和特殊机制上限的校准。"
        "**它不是最终版本的玩家难度或每周通关证据。**", "",
        "复核发现原固定队伍虽然通过 `validateGachaBuildState`，却没有选择觉醒分支，未通过完整的 "
        "`normalizeGachaProgression` 档案要求。旧战斗确实执行过，但其缺失分支的行为不能代表实际可保存的玩家阵容。"
        "后续 3,600 场合法培养校准和连续整周协力结果见 [guild-weekly-cooperation.md](guild-weekly-cooperation.md)；本文原始计数及来源哈希保持不变。", "",
        f"100 个首领／队伍／卡级组合中，按首领解锁时的满员工会人数推算，平均伤害能覆盖一周首领血量的仅 "
        f"**{totals['unlock_capacity_mean_reaches_hp_groups']}/100** 组；按 55 人上限推算为 "
        f"**{totals['capacity55_mean_reaches_hp_groups']}/100** 组。"
        "这些比例是实测单次伤害的算术投影，不是连续协力实测通关率。", "",
        f"800 次单人出战均未击杀首领，其中 {totals['timed_out']} 次达到回合上限、"
        f"{totals['all_dead']} 次全灭，{totals['zero_damage']} 次净伤害为零。"
        "公会本身是协力玩法，单次未击杀并不等同于设计错误；后续投影显示高阶首领的周清压力仍非常大。", "",
        "## 实测口径", "",
        f"每个首领测试两套六人 SR 队伍，在 50／75／100／125／150 级分别运行种子 {start}–{start+seeds-1}，每组 {seeds} 场，共 100 组。", "",
        "- 霜链 `frost_chain`：`c24、c11、c05、c14、c17、c26`。",
        "- 雨护 `rain_escort`：`c24、c11、c10、c25、c17、c26`。",
        "- 每卡 7 星，技能等级为卡级减一，突破阶 4、加阶 0，努力阶段 2、五项各 800；专武 20 级，四件装备 15 级／1 星。只持有这六卡，无全图鉴加成。船长与卡牌同级。",
        "- 每战从首领满血开始，最多 20 回合，读取真实战报的初始与最终 HP。原夹具仅通过构筑检查，缺失觉醒分支，不能称为完整合法玩家档案。",
        "- 本轮固定培养用来比较等级变化；它不代表 150 级账号所有培养项目均已完成，也未覆盖特殊卡或全部阵容。", "",
        "## 首领属性与解锁", "",
        "旧编号 1–5 保留；新增编号 6–10 插入对应等级，每级恰好新增一个副本，已解锁副本可独立选择。原首领奖励未乘 20。", "",
        "| 公会等级 | 稳定编号 | 首领 | 生命 | 攻击 | 防御 | 满员人数 | 每周全员次数 |",
        "| ---: | ---: | --- | ---: | ---: | ---: | ---: | ---: |",
    ]
    for stage in stages:
        rule = rules[stage]
        members = 10 + (rule["required_level"] - 1) * 5
        lines.append(f"| {rule['required_level']} | {stage} | {rule['name']} | {rule['max_hp']:,} | {rule['attack']:,} | {rule['defense']:,} | {members} | {members*14} |")
    lines += [
        "", "每次挑战消耗 10 体力，每人每天共两次，所有副本共享次数；每周最多 14 次。"
        "无论是否击杀，每次合法挑战发放 50 公会币、8 研训墨和 60 公会经验。"
        "周一北京时间 00:00，所有首领血量和周通关记录重置；已有公会成长与个人货币保留。", "",
        "## 150 级固定培养：最高人数也不能消除高阶缺口", "",
        "下表的平均伤害合并两队各 8 场，即假设全会成员等比例使用两套队伍。"
        "每周投影 = 单次平均净伤害 × 人数 × 14 ÷ 首领最大生命；最佳投影重复使用本组 16 场的最大净伤害。"
        "低于 100% 表示该投影未覆盖首领血量。**超过 100% 也不是已验证通关**：连续挑战时的残血、护盾、回复和出手顺序未在本轮协力投影中重演。", "",
        "| 公会等级 | 两队平均净伤害／次 | 平均回合 | 平均存活／6 | 解锁满员平均周比例 | 55 人平均周比例 | 55 人样本最佳周比例 |",
        "| ---: | ---: | ---: | ---: | ---: | ---: | ---: |",
    ]
    for stage in stages:
        rule = rules[stage]
        selected = [fight for row in rows if row["stage"] == stage and row["card_and_captain_level"] == 150 for fight in row["fights"]]
        damage = mean(fight["damage"] for fight in selected)
        best = max(fight["damage"] for fight in selected)
        unlock_attempts = (10 + (rule["required_level"] - 1) * 5) * 14
        lines.append(f"| {rule['required_level']} | {damage:,.2f} | {mean(fight['rounds'] for fight in selected):.2f} | {mean(fight['survivors'] for fight in selected):.2f} | {damage*unlock_attempts/rule['max_hp']:.4%} | {damage*770/rule['max_hp']:.4%} | {best*770/rule['max_hp']:.4%} |")
    lines += [
        "", "4 级首领有每回合回复 8% 最大生命的机制。它在 80 场出战中有 66 场最终回满，净伤害为零；"
        "150 级两队合并的 55 人平均周投影也仅 0.0347%。这类回复战不能用输出总伤害代替实际扣除的共享血量。",
        "", "6–10 级首领的 400 场测试全部全灭，包含两队 150 级样本。8–10 级的 55 人平均周投影各不足首领血量的 1%。"
        "在所测培养与阵容下，这些首领不能据本报告列为稳定周清来源。未来提升阵容或培养后是否可清，需要相应实际样本。",
        "", "2 级首领在 150 级两队合并、55 人平均投影为 88.2773%，重复使用观测到的最佳伤害则为 136.7811%。"
        "均值与最佳样本跨越 100% 说明结果依赖输出分布，不能用最佳种子宣称已可周清。",
        "", "不能把 `equivalent_weeks_without_reset` 当作实际完成天数。它仅表示关闭周重置后的算术等价周数，"
        "游戏会每周回满。每个表格单元也都假设全会次数集中到一个首领，不能将十个首领的覆盖率相加为同周十关通关。", "",
        "## 负面效果与战斗安全检查", "",
        "公会普通攻击使用独立负面列表，替代旧版侵蚀／削怒分支；狂怒、护盾、回复、反射机制保留。"
        "禁魔阻止一次行动中的怒气技能，保留怒气且可被净化；破甲降低 30% 防御、迟滞降低 20% 速度，均持续两次行动；"
        "侵蚀每次按目标最大生命 2% 结算，上限为首领攻击的 35%，持续两次行动。", "",
        "| 效果 | 含该状态快照的战斗数／800 | 活跃状态快照总数 |",
        "| --- | ---: | ---: |",
    ]
    for effect, label in zip(effects, ("禁魔", "破甲", "迟滞", "侵蚀")):
        lines.append(f"| {label} | {totals['fights_with_affliction'][effect]} | {snapshots[effect]:,} |")
    lines += [
        "", "计数是每个事件中的活跃状态快照，同一次效果可被反复记录；它不是独立施加次数或命中率，"
        "部分状态也可能来自其他真实技能。8–10 级首领的 240 场快照中没有活跃负面，"
        "代码只向仍存活的命中目标施加效果，快速致死会让这个前提不成立；这批实测不能证明这些等级的四种负面均已实际触发。",
        "", "状态单元测试另覆盖禁魔保留怒气、净化、眩晕与额外行动时序、联动小技能阻断、"
        "旧侵蚀／削怒不叠加，以及持续伤害致死后不再行动。每场矩阵均断言 HP 在 0 至最大生命之间、"
        "伤害／治疗／反射非负、最终净伤害与首领扣血一致。9,450,000,000 的最高生命由 64 位整数处理，"
        "全部十个首领总血量仍低于浏览器精确整数范围；这些检查证明数值完整性，不替代平衡验收。", "",
        "## 完整 100 组实测与周投影", "",
        "每行 8 场。两个周比例分别按解锁等级满员和 55 人计算，均使用该行均值；"
        "最后一列只重复该行最佳实测伤害。阵容字段与原始结果保持一致，全部零伤害和全灭样本保留。", "",
        "| 公会级／编号 | 卡级 | 阵容 | 战力 | 平均净伤害 | 伤害最小–最大 | 平均回合 | 平均存活 | 零伤／全灭 | 解锁满员周比例 | 55 人平均周比例 | 55 人最佳周比例 |",
        "| --- | ---: | --- | ---: | ---: | --- | ---: | ---: | --- | ---: | ---: | ---: |",
    ]
    for row in sorted(summary_rows, key=lambda row: (row["required_guild_level"], row["card_and_captain_level"], row["formation"])):
        lines.append(f"| {row['required_guild_level']}／{row['stage']} | {row['card_and_captain_level']} | {row['formation']} | {row['power']:,} | {row['mean_damage']:,.2f} | {row['min_damage']:,}–{row['max_damage']:,} | {row['mean_rounds']:.2f} | {row['mean_survivors']:.2f} | {row['zero_damage']}／{row['all_dead']} | {row['unlock_capacity_mean_hp_ratio']:.4%} | {row['capacity55_mean_hp_ratio']:.4%} | {row['capacity55_best_hp_ratio']:.4%} |")
    lines += ["", "## 可复核来源", "", "原始证据位于项目外 `final-verified/db`，未将截图或完整战报图片加入项目。"
              "相邻 `guild-raid-balance.json` 保留汇总原始计数、100 组数据及全部来源代码哈希。", ""]
    for name, digest in hashes.items():
        lines.append(f"- `{name}`：`{digest}`。")
    lines += ["", "`summarize-guild-raid.py` 会逐组检查种子、首领属性与元信息，独立重算全部 1,000 个周投影后生成本报告。"
              "本次报告生成执行战斗数为 0，所分析的 800 场来自前述生产战斗测试。", ""]
    output.write_text("\n".join(lines), encoding="utf-8")
    print(json.dumps(totals, ensure_ascii=False))


if __name__ == "__main__":
    run()
