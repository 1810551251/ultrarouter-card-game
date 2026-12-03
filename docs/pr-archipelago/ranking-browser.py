"""Verify ranking UI with synthetic server fixtures; screenshots are never inspected."""
from functools import partial
from http.server import SimpleHTTPRequestHandler, ThreadingHTTPServer
import argparse
import json
from pathlib import Path
from threading import Thread
from urllib.parse import urlsplit

from playwright.sync_api import sync_playwright


parser = argparse.ArgumentParser()
parser.add_argument("--root", type=Path, default=Path(__file__).resolve().parents[2])
parser.add_argument("--out", type=Path)
args = parser.parse_args()
ROOT = args.root.resolve()
OUT = (args.out or ROOT.parent / "archipelago-evidence").resolve()
assert not OUT.is_relative_to(ROOT), "Review screenshots must stay outside the source checkout."
SHOTS = OUT / "screenshots"
SHOTS.mkdir(parents=True, exist_ok=True)


def rules(name):
    return json.loads((ROOT / "backend/model" / ("gacha_" + name + ".json")).read_text(encoding="utf-8"))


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


def run():
    configs = {key: rules(key) for key in ("market", "items", "cultivation", "training", "equipment", "card_exchange")}
    configs["market"]["card_exchange"] = configs.pop("card_exchange")
    world = rules("world")
    edition = world["editions"][str(world["edition"])]
    rotation = world["rotations"][-1]["heroes"]
    assert world["rank_min_points"] == 51
    ticket = next(item for item in configs["market"]["offers"] if item["id"] == "arena_challenge_ticket")
    assert (ticket["price"], ticket["amount"], ticket["limit"]) == (40, 1, 2)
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
                loaded = page.evaluate("({ladder:typeof renderLadder,world:typeof refreshWorldPool,store:typeof Store})")
                assert loaded == {"ladder": "function", "world": "function", "store": "object"}, {"loaded": loaded, "errors": errors, "scriptFailures": script_failures}
                page.evaluate("""data => {
                    const now=Date.parse('2026-12-03T02:00:00Z'), copy=value=>JSON.parse(JSON.stringify(value));
                    Store.sessionEpoch=12; Store.authUserId=7; Store.ready=()=>true; Store.serverNow=()=>now;
                    Store.profile={...data.configs,user_id:7}; Store.refresh=async()=>Store.profile;
                    SITE_ACCOUNT={name:'晴帆旅人'};
                    SAVE={pity:10,totalPull:100,summon_chests:3,stamina:110,staminaMax:120,token:180,gold:8800,multi:0,
                      daily:{tokenGained:0,date:'2026-12-03'},history:[],stars:{},cleared:{},power:62000,
                      market:{bought:{},slot:now-1000,next:now+7200000},mats:{arena_coin:200,arena_challenge_ticket:2,limited_ticket:60},
                      squad:['c01','c04','c05','c11','c13','c22'],
                      girls:Object.fromEntries(['c01','c04','c05','c11','c13','c22'].map(id=>[id,{star:5,level:55}])),
                      captain:{level:60},progression:{permits:10,reserve_squad:[]},gem_inventory:{},chip_inventory:{},sigils:{},mailbox:{messages:[]}};
                    window.rankingWorld={week:'2026-11-30',hero:data.rotation[0],rotation:data.rotation,open:true,
                      closes_at:Date.parse('2026-12-05T00:00:00+08:00'),next_open:Date.parse('2026-12-07T00:00:00+08:00'),
                      settled:false,rank_min_points:51,...data.edition,
                      me:{week:'2026-11-30',hero:data.rotation[0],points:0,chest_mask:0,final_rank:0},
                      board:[],previous:null,unclaimed:[]};
                    const squad=SAVE.squad.map(id=>({id,level:55,star:5}));
                    const opponents=[49,48,47,46,45].map((rank,index)=>({id:80+index,rank,best_rank:rank,name:['逐光远航','风湾来信','薄荷观星','晴空回声','珊瑚邮船'][index],guild_name:'晨曦海港',power:59000+index*1000,squad}));
                    window.rankingLadder={me:{id:7,rank:50,best_rank:40,name:'晴帆旅人',guild_name:'晨曦海港',power:62000,squad,cooldown_until:0},
                      best_rank:40,remaining:5,limit:5,total:125,server_now:now,next_settlement:now+36000000,next_reset:now+60000000,
                      opponents,board:opponents,history:[],rewards:copy(data.configs.market.ladder_rewards),
                      best_rewards:[{max_rank:100,token:200},{max_rank:50,token:400},{max_rank:20,token:600},{max_rank:10,token:1000},{max_rank:3,token:1500},{max_rank:1,token:2500}]
                        .map(tier=>({...tier,can_claim:tier.max_rank>=40,claimed:false,delivered_at:0})),
                      mail:[{day:'2026-11-27',kind:'daily',rank:50,token:120,arena_coin:55,limited_ticket:2,
                        materials:{mat_r:60,mat_sr:30,mat_ssr:8},settled_at:now-86400000,delivered_at:now-86399000,claimed:false}]};
                    window.rankingRequests=[];
                    Store.api=async endpoint=>{
                      if(endpoint===SITE.ep.world) return copy(rankingWorld);
                      if(endpoint===SITE.ep.ladder) return copy(rankingLadder);
                      throw new Error('Unexpected review endpoint: '+endpoint);
                    };
                    Store.mutate=async(action,fields)=>{
                      rankingRequests.push({action,fields:copy(fields)});
                      return await new Promise(resolve=>window.rankingResolve=resolve);
                    };
                    document.getElementById('app').classList.remove('hidden');
                    document.getElementById('title-screen').classList.add('hidden');
                    nav('page-gacha'); selectDrawPool('world');
                }""", {"configs": configs, "edition": edition, "rotation": rotation})
                page.wait_for_selector(".sw-frame")
                world_rows = []
                for points in (0, 50, 51):
                    page.evaluate("""async points=>{
                        rankingWorld.me.points=points;
                        rankingWorld.board=points>=51?[{rank:1,name:'晴帆旅人',self:true,points,shards:rankingWorld.tiers[0].shards}]:[];
                        await refreshWorldPool();
                    }""", points)
                    own = page.locator(".sw-my-rank").inner_text()
                    assert ("第 1 名" if points == 51 else "未上榜") in own
                    assert "达到 51 分才有上榜资格" in page.locator(".sw-board-note").inner_text()
                    chest = page.locator('.sw-frame [data-world-action="world_chest"][data-count="50"]')
                    assert chest.is_disabled() == (points < 50)
                    assert page.locator('.sw-frame [data-world-action="world_rank"]').count() == 0
                    world_rows.append({"points": points, "rank": 1 if points == 51 else None, "chest50Enabled": points >= 50, "prematureRankClaim": False})
                    if points:
                        capture(page, f"ranking-world-{points}-{width}.png", screenshots)
                page.evaluate("""async ()=> {
                    rankingWorld.unclaimed=[{week:'2026-11-23',hero:'c03',points:8,chest_mask:0,
                      chests:[{points:3,shards:2,tickets:0},{points:8,shards:3,tickets:1}],
                      final_rank:1,prize_shards:40,rank_claimed:false}];
                    await refreshWorldPool();
                }""")
                page.locator('[data-world-action="history"]').click()
                past = page.locator('.sw-dialog [data-world-action="world_rank"][data-week="2026-11-23"]')
                assert past.is_enabled()
                assert "本期积分：8" in page.locator(".sw-dialog").inner_text()
                past.click()
                page.wait_for_function("rankingRequests.length===1")
                assert page.evaluate("rankingRequests[0]") == {"action": "world_rank", "fields": {"item_id": "2026-11-23"}}
                page.evaluate("rankingWorld.unclaimed[0].rank_claimed=true; rankingResolve({drops:['往期排名奖励已确认']})")
                page.wait_for_function("!currentWorldPool().busy && !currentWorldPool().pending")
                assert past.is_disabled()
                page.locator('[data-world-action="close-panel"]').click()
                page.locator('[data-world-action="rules"]').click()
                assert "积分超过 50 分（达到 51 分）" in page.locator(".sw-dialog").inner_text()
                assert "已结算往期保留原排名领奖资格" in page.locator(".sw-dialog").inner_text()
                page.locator('[data-world-action="close-panel"]').click()

                page.evaluate("nav('page-arena')")
                page.wait_for_selector("[data-ladder-challenge]")
                assert page.locator("[data-ladder-challenge]").first.is_enabled()
                assert "免费" in page.locator("[data-ladder-challenge]").first.inner_text()
                page.locator("[data-ladder-challenge]").first.click()
                assert "免费" in page.locator("[data-ladder-submit]").inner_text()
                assert "挑战券会保留" in page.locator("#modal-box").inner_text()
                assert page.evaluate("SAVE.mats.arena_challenge_ticket") == 2
                page.locator("#modal-box").get_by_role("button", name="返回", exact=True).click()
                page.evaluate("async()=>{rankingLadder.remaining=0;await renderArena()}")
                assert page.locator("[data-ladder-challenge]").first.is_enabled()
                assert "1 张券" in page.locator("[data-ladder-challenge]").first.inner_text()
                capture(page, f"ranking-arena-tickets-{width}.png", screenshots)
                page.locator("[data-ladder-challenge]").first.click()
                assert "1 张挑战券" in page.locator("[data-ladder-submit]").inner_text()
                assert page.locator("[data-ladder-ticket-shop]").is_hidden()
                page.locator("[data-ladder-submit]").click()
                page.wait_for_function("rankingRequests.length===2")
                assert page.locator("[data-ladder-submit]").is_disabled()
                assert page.evaluate("SAVE.mats.arena_challenge_ticket") == 2
                assert page.evaluate("rankingRequests[1]") == {"action": "ladder_challenge", "fields": {"opponent_id": 80, "count": 49}}
                page.evaluate("rankingResolve(null)")
                page.wait_for_function("!ladderActionPending")
                assert page.locator("[data-ladder-submit]").is_enabled()
                assert page.evaluate("SAVE.mats.arena_challenge_ticket") == 2
                page.evaluate("SAVE.mats.arena_challenge_ticket=0;tickLadderClock()")
                assert page.locator("[data-ladder-submit]").is_disabled()
                assert page.locator("[data-ladder-challenge]").first.is_disabled()
                assert page.locator("[data-ladder-ticket-shop]").is_visible()
                capture(page, f"ranking-arena-no-ticket-{width}.png", screenshots)
                page.locator("[data-ladder-ticket-shop] button").click()
                offer = page.locator(".shop-arena_challenge_ticket")
                offer.wait_for()
                assert "竞技场挑战券" in offer.inner_text()
                assert "40 竞技场币" in offer.inner_text()
                assert "个人剩余 2 / 2" in offer.inner_text()
                capture(page, f"ranking-ticket-shop-{width}.png", screenshots)
                offer.locator("button").click()
                page.locator("#modal-box").get_by_role("button", name="确认兑换", exact=True).click()
                page.wait_for_function("rankingRequests.length===3")
                assert page.evaluate("SAVE.mats.arena_coin") == 200
                assert page.evaluate("SAVE.mats.arena_challenge_ticket") == 0
                assert page.evaluate("rankingRequests[2].action") == "shop"
                assert page.evaluate("rankingRequests[2].fields.item_id") == "arena_challenge_ticket"
                page.evaluate("""()=>{
                    SAVE.market.bought.arena_challenge_ticket=1;
                    SAVE.mats.arena_coin=160; SAVE.mats.arena_challenge_ticket=1;
                    rankingResolve({drops:['竞技场挑战券 ×1']});
                }""")
                page.wait_for_function("document.getElementById('modal-mask').classList.contains('hidden')")
                assert "个人剩余 1 / 2" in offer.inner_text()
                page.evaluate("nav('page-arena')")
                page.wait_for_selector("[data-ladder-challenge]")
                assert page.locator("[data-ladder-challenge]").first.is_enabled()
                page.evaluate("""async ()=>{
                    rankingLadder.me.cooldown_until=Store.serverNow()+10000;
                    await renderArena();
                }""")
                assert page.locator("[data-ladder-challenge]").first.is_disabled()
                page.evaluate("""async ()=>{
                    rankingLadder.me.cooldown_until=0; rankingLadder.remaining=5;
                    await renderArena();
                }""")
                assert "免费" in page.locator("[data-ladder-challenge]").first.inner_text()
                assert page.evaluate("SAVE.mats.arena_challenge_ticket") == 1
                before_display = page.evaluate("JSON.stringify(SAVE)")
                page.evaluate("pickArenaTab('ladder-rewards')")
                page.wait_for_selector(".ladder-reward-tier")
                tiers = page.locator(".ladder-reward-tier")
                assert tiers.count() == 6
                for index, amount in enumerate((200, 170, 140, 110, 80, 60)):
                    assert f"竞技场币 ×{amount}" in tiers.nth(index).inner_text().replace("\n", " ")
                assert "竞技场币 ×55" in page.locator(".ladder-mail").inner_text().replace("\n", " ")
                assert before_display == page.evaluate("JSON.stringify(SAVE)")
                capture(page, f"ranking-arena-rewards-{width}.png", screenshots)
                page.evaluate("showLadderRules()")
                assert "胜利获得 24 竞技场币，失败获得 15 竞技场币" in page.locator("#modal-box").inner_text()
                assert "优先使用免费次数" in page.locator("#modal-box").inner_text()
                assert not errors, errors
                assert not script_failures, script_failures
                results.append({
                    "width": width, "worldPoints": world_rows, "past8PointRankClaimPreserved": True,
                    "freeBeforeTicket": True, "zeroFreeWithTicketEnabled": True, "zeroFreeWithoutTicketDisabled": True,
                    "cooldownBlocksTicket": True, "ticketShopPrice": 40, "ticketShopLimit": 2,
                    "clientDoesNotDebit": True, "oldDailyMailCoins": 55, "newDailyCoins": [200, 170, 140, 110, 80, 60],
                    "requests": page.evaluate("rankingRequests"), "screenshots": screenshots,
                    "errors": errors, "scriptFailures": script_failures,
                })
                page.close()
            browser.close()
    finally:
        server.shutdown()
        server.server_close()
    (OUT / "ranking-browser.json").write_text(json.dumps({
        "profile": "synthetic server fixtures; UI evidence only, backend verified separately",
        "imagesInspected": False, "runs": results,
    }, ensure_ascii=False, indent=2) + "\n", encoding="utf-8")


if __name__ == "__main__":
    run()
