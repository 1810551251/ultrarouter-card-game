"""Verify real continuous guild weeks without running combat.

Usage: python summarize-weekly-cooperation.py /external/final-200/db /external/guild-calibration
"""
from collections import Counter, defaultdict
import hashlib
import json
from pathlib import Path
from statistics import mean
import sys


def load(path):
    raw = path.read_bytes()
    return json.loads(raw), hashlib.sha256(raw).hexdigest()


def run():
    source, calibration_source = (Path(value).resolve() for value in sys.argv[1:])
    here = Path(__file__).resolve().parent
    data, digest = load(source / "guild-weekly-cooperation.json")
    fixtures, fixture_digest = load(source / "guild-weekly-fixtures.json")
    candidate, candidate_digest = load(source / "candidate-source-hashes.json")
    calibration, calibration_digest = load(calibration_source / "guild-trained-calibration.json")
    for name, value in data["source_sha256"].items():
        assert candidate["backend/model/" + name] == value
    assert len(fixtures) == 40 and data["weeks_per_scenario"] == 2
    levels, order = data["levels_by_guild_level"], [1, 6, 2, 7, 3, 8, 4, 9, 5, 10]
    rules = {index + 1: rule for index, rule in enumerate(data["runtime_rules"])}
    rows = data["rows"]
    expected = {(band, mode, level, sample)
                for band in ("mature", "max_investment")
                for mode in ("focused_current", "all_unlocked")
                for level in range(1, 11) for sample in range(2)}
    assert {(r["investment_band"], r["mode"], r["guild_level"], r["week_sample"]) for r in rows} == expected
    assert len(rows) == len(expected) == data["groups"] == 80
    totals = Counter()
    compact = []
    for row in rows:
        level = row["guild_level"]
        capacity = 10 + (level - 1) * 5
        active = capacity * 7 // 10
        selected = order[:level] if row["mode"] == "all_unlocked" else [order[level - 1]]
        assert row["capacity"] == capacity and row["active_members"] == active
        assert row["card_and_captain_level"] == levels[level - 1]
        assert row["attempt_budget"] == active * 14
        assert [boss["stage"] for boss in row["bosses"]] == selected
        hp = {stage: rules[stage]["HP"] for stage in selected}
        daily, attempts, damage = Counter(), Counter(), Counter()
        per_boss, finish = Counter(), {}
        current = 0
        for sequence, fight in enumerate(row["attacks"], 1):
            user, stage, day = fight["user_id"], fight["stage"], fight["day"]
            assert 1 <= user <= active and 1 <= day <= 7 and stage == selected[current]
            assert fight["sequence"] == sequence and fight["before_hp"] == hp[stage] > 0
            assert 0 <= fight["net_damage"] <= hp[stage]
            assert 1 <= fight["rounds"] <= 20 and 0 <= fight["survivors"] <= 6
            assert fight["formation"] == ("frost_chain" if user % 2 else "rain_escort")
            hp[stage] -= fight["net_damage"]
            assert fight["after_hp"] == hp[stage]
            assert fight["cleared"] == (hp[stage] == 0)
            daily[user, day] += 1
            attempts[user] += 1
            damage[user] += fight["net_damage"]
            per_boss[stage] += 1
            assert daily[user, day] <= 2 and attempts[user] <= 14
            if fight["cleared"]:
                finish[stage] = (day, sequence)
                current += 1
            totals["fights"] += 1
            totals["zero_damage"] += fight["net_damage"] == 0
            totals["all_dead"] += fight["survivors"] == 0
            totals["timed_out"] += fight["timed_out"]
        assert len(row["members"]) == capacity
        for member in row["members"]:
            user = member["user_id"]
            assert member["active"] == (user <= active)
            assert member["attempts"] == attempts[user] and member["net_damage"] == damage[user]
            assert member["daily_counts"] == [daily[user, day] for day in range(1, 8)]
        for boss in row["bosses"]:
            stage = boss["stage"]
            assert boss["initial_hp"] == rules[stage]["HP"]
            assert boss["remaining_hp"] == hp[stage]
            assert boss["net_damage"] == boss["initial_hp"] - hp[stage]
            assert boss["attempts"] == per_boss[stage]
            assert (boss["finish_day"], boss["finish_at_attempt"]) == finish.get(stage, (0, 0))
        assert row["attempts_used"] == len(row["attacks"]) == sum(attempts.values())
        assert row["unused_attempts"] == row["attempt_budget"] - row["attempts_used"] >= 0
        assert row["initial_selected_hp"] == sum(rules[stage]["HP"] for stage in selected)
        assert row["remaining_selected_hp"] == sum(hp.values())
        assert row["net_damage"] == sum(damage.values()) == row["initial_selected_hp"] - row["remaining_selected_hp"]
        assert row["bosses_cleared"] == len(finish)
        assert row["all_selected_cleared"] == (current == len(selected))
        if row["all_selected_cleared"]:
            assert row["finish_day"] == row["attacks"][-1]["day"]
        else:
            assert row["finish_day"] == 0 and row["attempts_used"] == row["attempt_budget"]
        compact.append({key: value for key, value in row.items() if key not in ("members", "attacks")})
    assert totals["fights"] == data["fights"]
    scenarios = defaultdict(list)
    for row in compact:
        scenarios[row["investment_band"], row["mode"], row["guild_level"]].append(row)
    for group in scenarios.values():
        group.sort(key=lambda r: r["week_sample"])
    projections = []
    for multiplier in (1, 2, 3):
        selected_rows = [r for r in calibration["rows"]
                         if r["attack_defense_base_multiplier"] == multiplier
                         and r["investment_band"] == "mature"
                         and r["card_and_captain_level"] == 150
                         and r["required_guild_level"] == 10]
        assert len(selected_rows) == 2 and all(len(r["fights"]) == 4 for r in selected_rows)
        average = mean(f["damage"] for r in selected_rows for f in r["fights"])
        projections.append({"attack_defense_multiplier": multiplier, "full_hp_mean_damage": average,
                            "active_members": 38, "attempts": 532,
                            "focused_week_projection_ratio": average * 532 / rules[10]["HP"]})
    report = {"status": "measured_continuous_weeks", "source_artifacts_sha256": {
        "guild-weekly-cooperation.json": digest, "guild-weekly-fixtures.json": fixture_digest,
        "candidate-source-hashes.json": candidate_digest, "guild-trained-calibration.json": calibration_digest},
        "source_sha256": data["source_sha256"], "totals": dict(totals), "groups": len(rows),
        "calibration_projection": projections, "rows": compact}
    (here / "guild-weekly-cooperation.json").write_text(json.dumps(report, ensure_ascii=False, indent=2) + "\n", encoding="utf-8")
    lines = [
        "# 公会十级副本：合法培养与连续整周协力实测", "",
        f"当前公会配置完成 **{len(rows)} 个整周情景、{totals['fights']:,} 场真实战斗**。"
        "首领生命保留旧基线20倍，攻防采用2倍；护盾、恢复与反射按生产上限生效。"
        "每场继承上一次保存的首领剩余血量，没有用平均伤害乘次数冒充整周通关。", "",
        "成熟培养两队在1～10级均能集中打完当级新首领；10级两周分别用437、445次，在第6天结束。"
        "同样的出勤若从第一关依次打全部已解锁首领，成熟培养在8～10级不能一周全清。"
        "高投入队在10级两周分别用370、376次，第5天清完十关。"
        "这证明所测两档在当前规则下的合作差异，不证明所有阵容或出勤安排都能重复结果。", "",
        "## 实际预算和阵容", "",
        "公会满员人数依次为10、15、20、25、30、35、40、45、50、55。"
        "每周固定可出勤人数取 `floor(容量×70%)`，每人每天两次、七天共14次。"
        "例如55人公会可出勤38人、共532次，不能按38.5人或539次计算。"
        "完成选定目标后停止，因此部分可出勤成员可能还没有用满次数。", "",
        "1～10级对应卡牌及船长等级50、60、70、80、90、100、110、125、140、150。"
        "成员按编号奇偶固定使用霜链或雨护六SR队，每人一周使用同一套卡，避免无代价切换未拥有阵容。"
        "两队都只拥有上阵六张卡，不附加全图鉴加成。", "",
        "- 成熟档目标10星，当前级别最高可开突破，努力值随级别为2300～8500；装备30级8星，"
        "武觉1，金色宝石和芯片60级6阶，个体20，夜巡2阶，携带物5级，品质2印章。",
        "- 高投入档目标12星，当前级别可开突破，努力33000；装备30级15星，武觉2，"
        "红色宝石和芯片120级12阶，个体31，夜巡3阶，携带物10级，品质3印章。",
        "- 50级两档都按实际门槛降至7星、二阶觉醒、装备7星、武觉1、7宝石孔和3潜能；"
        "没有假定曾经达到更高等级。全部卡显式选各职业第一条合法觉醒分支，"
        "通过宝石、努力、船长、觉醒进度、构筑与培养账本校验。固定分支与装备搭配不代表最优解。", "",
        "## 成熟培养：集中当级新首领", "",
        "| 公会级 | 卡级 | 可出勤／满员 | 周预算 | 两周实际次数 | 两周完成日 |",
        "| ---: | ---: | ---: | ---: | --- | --- |",
    ]
    for level in range(1, 11):
        group = scenarios["mature", "focused_current", level]
        r = group[0]
        lines.append(f"| {level} | {levels[level-1]} | {r['active_members']}/{r['capacity']} | {r['attempt_budget']} | "
                     f"{group[0]['attempts_used']}、{group[1]['attempts_used']} | {group[0]['finish_day']}、{group[1]['finish_day']} |")
    lines += ["", "## 同一预算依次挑战全部已解锁首领", "",
              "| 公会级 | 成熟档：两周完成关数 | 成熟档：次数／预算 | 成熟档：完成日 | 高投入档：两周次数／预算 | 高投入档：完成日 |",
              "| ---: | --- | --- | --- | --- | --- |"]
    for level in range(1, 11):
        mature = scenarios["mature", "all_unlocked", level]
        maximum = scenarios["max_investment", "all_unlocked", level]
        budget = mature[0]["attempt_budget"]
        days = "、".join(str(r["finish_day"]) if r["finish_day"] else "未全清" for r in mature)
        lines.append(f"| {level} | {mature[0]['bosses_cleared']}/{level}、{mature[1]['bosses_cleared']}/{level} | "
                     f"{mature[0]['attempts_used']}、{mature[1]['attempts_used']}/{budget} | {days} | "
                     f"{maximum[0]['attempts_used']}、{maximum[1]['attempts_used']}/{budget} | "
                     f"{maximum[0]['finish_day']}、{maximum[1]['finish_day']} |")
    lines += ["", "成熟档8级两周还剩2,810,411,612和2,828,844,920生命，完成7/8关；"
              "9级还剩7,403,683,651和7,299,301,135，完成7/9关；"
              "10级还剩15,018,991,281和14,858,853,738，完成8/10关。"
              "这些都是当周失败的实测结果，周重置后不能把剩余伤害累计到下一周。", "",
              "十关总生命为27,709,000,000。10级成熟档若把预算全投新首领能够完成，"
              "并不意味着它也能同周清完之前九关；选择挑战目标与继续培养仍影响收益。", "",
              "## 选参对照与边界", "",
              "先前3,600场合法培养校准包含攻防1、2、3倍三个候选，每组4个种子。"
              "下表仅重算150级成熟档面对10级首领的满血样本；预算按38人×14次。"
              "它属于选参投影，实际通关结果以上面的连续整周为准。", "",
              "| 攻防倍数 | 满血样本平均净伤害 | 专打一关周投影／首领生命 |",
              "| ---: | ---: | ---: |"]
    for row in projections:
        lines.append(f"| {row['attack_defense_multiplier']} | {row['full_hp_mean_damage']:,.3f} | {row['focused_week_projection_ratio']:.3%} |")
    lines += ["", "生产机制上限：反射不超过受击者本次实际承受伤害的12%且不超过攻击者最大生命6%；"
              "恢复不超过首领基础攻击的2倍；护盾总量不超过首领基础攻击的8倍。"
              "实际战斗中的恢复可能抵消当次输出，持久化仍使用生产净伤害函数，绝不把恢复写成首领周血量增加。", "",
              "本测试锁定公会等级，未模拟一周内经验升级、体力获取与分配、奖励购买、领取或数据库事务。"
              "每次10体力，出满14次需每位成员每周140体力，这部分预算需结合经济测试判断。"
              "两周样本不是长期通关率估计；未覆盖全部卡、分支、阵容或成员错峰策略。"
              "旧800场缺失觉醒分支的全属性20倍对照保留于 [guild-raid-balance.md](guild-raid-balance.md)，"
              "不能混入这批合法队伍结果。", "",
              "## 来源与复核", "",
              "`TestGuildRaidV4WeeklyCooperationMatrix` 使用 `GACHA_GUILD_WEEKLY_COOP=1`、"
              "`GACHA_GUILD_WEEKLY_SEEDS=2`、`GACHA_GUILD_WEEKLY_SEED_OFFSET=12000`。"
              "每个情景和逐场种子独立编码并保留在仓库外原始JSON。"
              "本脚本重放每场HP记账、每日及每周次数、逐人贡献、各关剩余生命、停止时点，核对全部来源哈希，运行战斗数为0。", ""]
    for name, value in report["source_artifacts_sha256"].items():
        lines.append(f"- `{name}`：`{value}`。")
    lines += ["", "精简80组结果和完整来源代码哈希见 [guild-weekly-cooperation.json](guild-weekly-cooperation.json)。"
              "原始逐场与逐人证据位于项目外 `final-200/db`。", ""]
    (here / "guild-weekly-cooperation.md").write_text("\n".join(lines), encoding="utf-8")
    print(json.dumps({"groups": len(rows), **totals}, ensure_ascii=False))


if __name__ == "__main__":
    run()
