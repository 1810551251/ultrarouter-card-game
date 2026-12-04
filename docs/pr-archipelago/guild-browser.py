"""Exercise guild controls with Go-exported rules and synthetic account state."""
from copy import deepcopy
from functools import partial
from hashlib import sha256
from http.server import SimpleHTTPRequestHandler, ThreadingHTTPServer
import argparse
import json
from pathlib import Path
import re
from threading import Thread
from urllib.parse import urlsplit

from playwright.sync_api import sync_playwright


parser = argparse.ArgumentParser()
parser.add_argument("--root", type=Path, default=Path(__file__).resolve().parents[2])
parser.add_argument("--out", type=Path)
parser.add_argument("--catalog", type=Path, required=True, help="Final Go guild-raid-v4-catalog.json export")
parser.add_argument("--growth", type=Path, required=True, help="Final Go guild-growth-budget.json export")
args = parser.parse_args()
ROOT = args.root.resolve()
OUT = (args.out or ROOT.parent / "archipelago-evidence").resolve()
assert not OUT.is_relative_to(ROOT), "Review screenshots must stay outside the source checkout."
SHOTS = OUT / "screenshots"
SHOTS.mkdir(parents=True, exist_ok=True)


class Quiet(SimpleHTTPRequestHandler):
    def log_message(self, *_):
        pass


class ReviewServer(ThreadingHTTPServer):
    request_queue_size = 128


def capture(page, name, screenshots):
    overflow = page.evaluate("document.documentElement.scrollWidth > innerWidth")
    assert not overflow, {"screenshot": name, "horizontalOverflow": overflow}
    page.evaluate("window.scrollTo(0, 0)")
    target = SHOTS / name
    page.screenshot(path=str(target), full_page=True)
    screenshots.append({"file": name, "bytes": target.stat().st_size, "horizontalOverflow": False})


def load_rules():
    catalog_raw = args.catalog.read_bytes()
    growth_raw = args.growth.read_bytes()
    catalog, growth = json.loads(catalog_raw), json.loads(growth_raw)
    expected_order = [1, 6, 2, 7, 3, 8, 4, 9, 5, 10]
    assert catalog["raid_version"] == 4
    assert catalog["stage_order"] == expected_order
    assert catalog["daily_attempts"] == 2 and catalog["attack_stamina"] == 10
    assert len(catalog["stages"]) == 10
    assert [stage["stage"] for stage in catalog["stages"]] == expected_order
    assert [stage["required_level"] for stage in catalog["stages"]] == list(range(1, 11))
    for stage in catalog["stages"]:
        assert stage["hp"] == stage["max_hp"] == stage["base_hp_before_x20"] * 20
        assert stage["attack"] == stage["base_attack"] * 2
        assert stage["defense"] == stage["base_defense"] * 2
        assert stage["name"] and stage["description"] and stage["mechanic"]
        assert stage["coins"] > 0 and stage["resources"]
        assert all(isinstance(amount, int) and amount > 0 for amount in stage["resources"].values())
        assert "silence" in stage["afflictions"]
        assert set(stage["afflictions"]) <= {"silence", "armor_break", "slow", "venom"}
    assert catalog["source_sha256"], "The Go export must identify its source files."
    for name, expected in catalog["source_sha256"].items():
        assert Path(name).name == name, name
        raw = (ROOT / "backend/model" / name).read_bytes().replace(b"\r\n", b"\n")
        assert sha256(raw).hexdigest() == expected, f"Go raid export is stale: {name}"
    assert growth["version"] == 4
    levels, capacities = growth["level_xp"], growth["member_capacity"]
    assert len(levels) == len(capacities) == 10 and levels[0] == 0
    assert all(isinstance(value, int) for value in levels)
    assert all(left < right for left, right in zip(levels, levels[1:]))
    assert growth["base_capacity"] == 10 and growth["capacity_step"] == 5
    assert capacities == [growth["base_capacity"] + index * growth["capacity_step"] for index in range(10)]
    assert growth["per_member_daily_xp"] == 330 and growth["weekly_mission_xp"] == 3800
    # The catalog already verifies this source's hash. Bind the separate growth
    # export to its current table too, so an older version-4 table cannot slip in.
    progression_source = (ROOT / "backend/model/gacha_guild_progression.go").read_text(encoding="utf-8")
    table = re.search(r"var\s+guildLevelXP\s*=\s*\[\.\.\.\]int\{([^}]+)\}", progression_source)
    assert table, "Could not identify the current Go guild experience table."
    assert levels == [int(value.strip()) for value in table.group(1).split(",") if value.strip()]
    return catalog, growth, {
        "catalog": {"file": args.catalog.name, "sha256": sha256(catalog_raw).hexdigest()},
        "growth": {"file": args.growth.name, "sha256": sha256(growth_raw).hexdigest()},
        "sourceHashesVerified": catalog["source_sha256"],
        "raidVersion": catalog["raid_version"], "growthVersion": growth["version"],
        "levelXP": levels, "memberCapacity": capacities,
    }


def run():
    catalog, growth, inputs = load_rules()
    configs = {
        name: json.loads((ROOT / "backend/model" / ("gacha_" + name + ".json")).read_text(encoding="utf-8"))
        for name in ("market", "items")
    }
    # Numeric rules, rewards and descriptions come from the verified Go export.
    # Membership, attempts, damage rankings and claim history remain UI fixtures.
    stages = deepcopy(catalog["stages"])
    for stage in stages:
        stage.update(
            unlocked=stage["required_level"] <= 3, active=stage["required_level"] == 1,
            cleared=False, participated=False, can_claim=False, claimed=False, damage_ranking=[],
        )
    level_profiles = {
        str(level): {
            "level": level, "xp": growth["level_xp"][level - 1],
            "next_xp": growth["level_xp"][level] if level < 10 else 0,
            "member_limit": growth["member_capacity"][level - 1],
        }
        for level in (2, 3, 10)
    }
    stages[1]["damage_ranking"] = [
        {"rank": 1, "user_id": 22, "name": "<旧船员>", "damage": 120000, "attempts": 2, "member": False},
        {"rank": 2, "user_id": 7, "name": "晴帆旅人", "damage": 80000, "attempts": 1, "member": True},
    ]
    stages[1]["hp"] -= 200000
    stages[1]["participated"] = True
    stages[2]["damage_ranking"] = [
        {"rank": 1, "user_id": 7, "name": "第三副本记录", "damage": 60000, "attempts": 1, "member": True},
    ]
    stages[2]["hp"] -= 60000
    server = ReviewServer(("127.0.0.1", 0), partial(Quiet, directory=str(ROOT)))
    Thread(target=server.serve_forever, daemon=True).start()
    url = "http://127.0.0.1:" + str(server.server_port)
    results = []
    try:
        with sync_playwright() as engine:
            browser = engine.chromium.launch(headless=True)
            for width in (1365, 390):
                page = browser.new_page(viewport={"width": width, "height": 900}, locale="zh-CN", reduced_motion="reduce")
                errors, script_failures, screenshots = [], [], []
                page.on("pageerror", lambda error: errors.append(str(error)))
                page.on("requestfailed", lambda request: script_failures.append({"url": request.url, "error": request.failure}) if request.resource_type == "script" else None)
                page.on("response", lambda response: script_failures.append({"url": response.url, "status": response.status}) if response.request.resource_type == "script" and response.status >= 400 else None)

                def respond(route):
                    requested = route.request.url
                    if requested.startswith(url + "/") and not urlsplit(requested).path.startswith("/api/"):
                        route.continue_()
                    else:
                        route.fulfill(status=403, body='{"success":false}')

                page.route("**/*", respond)
                page.goto(url + "/index.html", wait_until="networkidle")
                assert page.evaluate("typeof renderFleet") == "function"
                page.evaluate("""data => {
                    const now=Date.parse('2026-12-03T02:00:00Z');
                    Store.sessionEpoch=14; Store.authUserId=7; Store.ready=()=>true; Store.serverNow=()=>now;
                    Store.profile={...data.configs,user_id:7,guild:{
                      name:'晴帆协力港',code:'0000000E',leader_id:7,role:'leader',...data.levelProfiles['3'],
                      coins:540,can_assign:true,can_manage:true,boss_week:'2026-W49',
                      attempt_limit:2,attempts_today:0,my_damage:140000,
                      members:[{user_id:7,name:'晴帆旅人',role:'leader'},{user_id:8,name:'潮声领航',role:'member'}],
                      raid_stages:data.stages,shop:[]}};
                    Store.refresh=async()=>Store.profile;
                    SAVE={stamina:110,staminaMax:120,token:180,gold:8800,multi:0,
                      daily:{tokenGained:0,date:'2026-12-03'},mats:{guild_coin:540},squad:['c01','c04','c05','c11','c13','c22'],
                      girls:Object.fromEntries(['c01','c04','c05','c11','c13','c22'].map(id=>[id,{star:5,level:55}])),
                      captain:{level:60},mailbox:{messages:[]}};
                    window.guildReviewRequests=[];
                    Store.mutate=async(action,fields)=>{
                      guildReviewRequests.push({action,fields:JSON.parse(JSON.stringify(fields))});
                      return await new Promise(resolve=>window.guildReviewResolve=resolve);
                    };
                    document.getElementById('app').classList.remove('hidden');
                    document.getElementById('title-screen').classList.add('hidden');
                    nav('page-fleet');
                }""", {"configs": configs, "stages": stages, "levelProfiles": level_profiles})
                page.wait_for_selector(".guild-hero")
                assert f"2 / {level_profiles['3']['member_limit']}" in page.locator(".guild-hero").inner_text()
                assert f"{level_profiles['3']['xp']:,} / {level_profiles['3']['next_xp']:,}" in page.locator(".guild-level").inner_text()
                assert page.locator(".guild-roadmap > span").count() == 10
                page.locator('[data-fleet-tab="raid"]').click()
                page.wait_for_selector("[data-guild-raid-focus]")
                ids = page.locator("[data-guild-raid-stage]").evaluate_all("nodes=>nodes.map(node=>Number(node.dataset.guildRaidStage))")
                assert ids == catalog["stage_order"]
                assert page.locator("[data-guild-raid-stage].is-locked").count() == 7
                assert page.locator("[data-guild-raid-focus]").get_attribute("data-guild-raid-focus") == "1"
                page.locator('[data-fleet-act="raidSelect"][data-value="6"]').click()
                page.wait_for_selector('[data-guild-raid-focus="6"]')
                attack = page.locator('[data-fleet-act="attack"]')
                assert attack.is_enabled()
                assert attack.get_attribute("data-value") == "6"
                assert page.evaluate("Store.profile.guild.raid_stages[0].cleared") is False
                assert "保留怒气，可净化" in page.locator(".guild-raid-focus").inner_text()
                assert page.locator('[data-guild-affliction="silence"]').count() == 1
                assert "已离会" in page.locator(".guild-damage-board").inner_text()
                assert "<旧船员>" in page.locator(".guild-damage-board").inner_text()
                assert page.locator(".guild-damage-board img").count() == 0
                assert "60.0%" in page.locator(".guild-damage-board").inner_text()
                capture(page, f"guild-independent-level2-{width}.png", screenshots)
                before = page.evaluate("JSON.stringify({save:SAVE,guild:Store.profile.guild})")
                attack.click()
                page.wait_for_function("guildReviewRequests.length===1")
                page.evaluate("document.querySelector('[data-fleet-act=\"attack\"]').click()")
                assert page.evaluate("guildReviewRequests") == [{"action": "guild_attack", "fields": {"count": 6}}]
                assert page.evaluate("JSON.stringify({save:SAVE,guild:Store.profile.guild})") == before
                page.evaluate("guildReviewResolve(null)")
                page.wait_for_function("fleetScreen.mutationEpoch===null")
                assert page.locator('[data-guild-raid-focus="6"]').count() == 1
                page.locator('[data-fleet-act="raidSelect"][data-value="2"]').click()
                page.wait_for_selector('[data-guild-raid-focus="2"]')
                assert "第三副本记录" in page.locator(".guild-damage-board").inner_text()
                assert "<旧船员>" not in page.locator(".guild-damage-board").inner_text()
                assert attack.get_attribute("data-value") == "2"
                page.locator('[data-fleet-act="raidSelect"][data-value="7"]').click()
                page.wait_for_selector('[data-guild-raid-focus="7"]')
                assert attack.is_disabled()
                assert "Lv.4" in attack.inner_text()
                page.evaluate("""async levelProfile=>{
                    const guild=Store.profile.guild;
                    Object.assign(guild,levelProfile);
                    guild.raid_stages.forEach(stage=>stage.unlocked=true);
                    await fleetLoad(true);
                }""", level_profiles["10"])
                page.locator('[data-fleet-act="raidSelect"][data-value="10"]').click()
                page.wait_for_selector('[data-guild-raid-focus="10"]')
                assert page.locator("[data-guild-affliction]").count() == 4
                assert f"{stages[-1]['max_hp']:,}" in page.locator(".guild-raid-focus").inner_text()
                assert f"{level_profiles['10']['xp']:,} · 满级" in page.locator(".guild-level").inner_text()
                assert page.locator("[data-guild-raid-stage].is-locked").count() == 0
                assert attack.is_enabled()
                capture(page, f"guild-level10-afflictions-{width}.png", screenshots)
                page.evaluate("async()=>{Store.profile.guild.attempts_today=2;await fleetLoad(true)}")
                assert attack.is_disabled()
                assert "今日次数已用完" in attack.inner_text()
                page.evaluate("""async levelProfile=>{
                    const guild=Store.profile.guild;
                    Object.assign(guild,levelProfile);
                    guild.attempts_today=0;
                    guild.raid_stages.forEach(stage=>{stage.unlocked=stage.required_level<=2;stage.can_claim=false});
                    Object.assign(guild.raid_stages.find(stage=>stage.stage===5),
                      {hp:0,cleared:true,participated:true,can_claim:true,claimed:false});
                    await fleetLoad(true);
                }""", level_profiles["2"])
                old_claim = page.locator('[data-fleet-act="bossClaim"][data-value="5"]')
                assert old_claim.is_enabled()
                old_claim.click()
                page.wait_for_function("guildReviewRequests.length===2")
                assert page.evaluate("guildReviewRequests[1]") == {"action": "guild_claim", "fields": {"count": 5}}
                assert page.evaluate("Store.profile.guild.coins") == 540
                page.evaluate("""()=>{
                    Object.assign(Store.profile.guild.raid_stages.find(stage=>stage.stage===5),{can_claim:false,claimed:true});
                    guildReviewResolve({drops:['历史副本首通奖励已确认']});
                }""")
                page.wait_for_function("fleetScreen.mutationEpoch===null")
                assert old_claim.is_disabled()
                assert "本周已领取" in old_claim.inner_text()
                assert not errors, errors
                assert not script_failures, script_failures
                results.append({
                    "width": width, "raidIDsInUnlockOrder": ids, "level3Unlocked": 3,
                    "independentLevel2BeforeLevel1Clear": True, "perRaidRanking": True,
                    "level10Afflictions": ["silence", "armor_break", "slow", "venom"],
                    "sharedAttempts": 2, "lockedAttackDisabled": True, "oldClaimAfterLevelRepair": True,
                    "clientDoesNotApplyDamageOrRewards": True, "requests": page.evaluate("guildReviewRequests"),
                    "levelProfilesFromGoExport": level_profiles,
                    "screenshots": screenshots, "errors": errors, "scriptFailures": script_failures,
                })
                page.close()
            browser.close()
    finally:
        server.shutdown()
        server.server_close()
    (OUT / "guild-browser.json").write_text(json.dumps({
        "profile": "Go-exported raid and growth rules with synthetic membership, damage, attempts and claim state; UI evidence only, backend and balance verified separately",
        "imagesInspected": False, "inputs": inputs, "runs": results,
    }, ensure_ascii=False, indent=2) + "\n", encoding="utf-8")


if __name__ == "__main__":
    run()
