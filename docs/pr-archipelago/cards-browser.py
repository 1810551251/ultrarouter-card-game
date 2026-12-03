"""Exercise the shipped pages with a synthetic profile and transaction receipts."""
from functools import partial
from http.server import SimpleHTTPRequestHandler, ThreadingHTTPServer
import argparse
import json
from pathlib import Path
from threading import Thread
from playwright.sync_api import sync_playwright

parser = argparse.ArgumentParser()
parser.add_argument("--root", type=Path, default=Path(__file__).resolve().parents[2])
parser.add_argument("--out", type=Path)
args = parser.parse_args()
ROOT = args.root.resolve()
OUT = (args.out or ROOT.parent / "archipelago-evidence").resolve()
assert not OUT.is_relative_to(ROOT), "Review screenshots must be outside the source checkout."
def rules(name):
    return json.loads((ROOT / "backend/model" / ("gacha_" + name + ".json")).read_text(encoding="utf-8"))

class Quiet(SimpleHTTPRequestHandler):
    def log_message(self, *_):
        pass

class ReviewServer(ThreadingHTTPServer):
    # The game loads many scripts concurrently; the default backlog of five
    # produces intermittent connection refusals on Windows review hosts.
    request_queue_size = 128

def label_above_button_frame(button):
    assert button.evaluate("""button => {
        const label=button.querySelector(':scope > span');
        if(!label || !label.textContent.trim()) return false;
        const text=getComputedStyle(label), frame=getComputedStyle(button,'::before');
        const bounds=label.getBoundingClientRect();
        return Number(text.zIndex)>Number(frame.zIndex) && bounds.width>0 && bounds.height>0;
    }"""), "The confirmation label must render above the decorative button frame."

def run():
    server = ReviewServer(("127.0.0.1", 0), partial(Quiet, directory=str(ROOT)))
    Thread(target=server.serve_forever, daemon=True).start()
    url = "http://127.0.0.1:" + str(server.server_port)
    configs = {k: rules(k) for k in ("market", "items", "cultivation", "training", "equipment", "card_exchange")}
    configs["market"]["card_exchange"] = configs.pop("card_exchange")
    configs["market"]["offers"] += [
        dict(id="card_offer_" + girl["id"], shop="card", resource=girl["id"], amount=1, limit=1, price=60, currency="card_stone_sr")
        for girl in rules("catalog")["GIRLS"] if girl["rarity"] == "SR"]
    path = OUT / "screenshots"
    path.mkdir(parents=True, exist_ok=True)
    results = []
    with sync_playwright() as engine:
        browser = engine.chromium.launch(headless=True)
        for mobile in (False, True):
            page = browser.new_page(viewport={"width": 412 if mobile else 1240, "height": 900},locale="zh-CN", reduced_motion="reduce")
            errors = []
            script_failures = []
            page.on("pageerror", lambda error: errors.append(str(error)))
            page.on("requestfailed", lambda request: script_failures.append({"url": request.url, "error": request.failure}) if request.resource_type == "script" else None)
            page.on("response", lambda response: script_failures.append({"url": response.url, "status": response.status}) if response.request.resource_type == "script" and response.status >= 400 else None)
            def respond(route):
                from urllib.parse import urlsplit
                requested = route.request.url
                if requested.startswith(url + "/") and not urlsplit(requested).path.startswith("/api/"):
                    route.continue_()
                else:
                    route.fulfill(status=403,body='{"success":false}')
            page.route("**/*", respond)
            page.goto(url + "/index.html", wait_until="networkidle")
            loaded = page.evaluate("({shelf:typeof summonChestShelf,render:typeof renderGacha,store:typeof Store})")
            assert loaded == {"shelf": "function", "render": "function", "store": "object"}, {"loaded": loaded, "errors": errors, "scriptFailures": script_failures}
            page.evaluate("""p => {
                window.cardRequests=[];
                Store.sessionEpoch=8; Store.authUserId=7;
                Store.profile=p; Store.ready=()=>true; Store.refresh=async()=>Store.profile;
                Object.assign(window,{});
                SAVE={pity:10,totalPull:100,summon_chests:3,stamina:110,staminaMax:120,token:180,gold:8800,multi:0,daily:{tokenGained:0,date:'2026-12-02'},history:[],stars:{},cleared:{},
                  market:{bought:{},slot:Date.now()-1000,next:Date.now()+7200000},mats:{card_stone_sr:72,card_stone_r:12,card_stone_s:12},squad:['c01'],girls:{c01:{star:1,level:1},c11:{star:2,level:3,investment:{paid:{field_notes:2}}}},captain:{level:20},progression:{permits:10,reserve_squad:[]},gem_inventory:{},chip_inventory:{},sigils:{}};
                Store.mutate=async(action,fields)=>{
                  window.cardRequests.push({action,fields});
                  if(action==='summon_chest'){SAVE.summon_chests++;SAVE.mats.summon_sr_choice=1}
                  if(action==='summon_choice'){SAVE.mats.summon_sr_choice=0; SAVE.girls[fields.girl_id]={star:2,level:1}}
                  if(action==='card_rebirth'){SAVE.girls[fields.girl_id].level=1; SAVE.girls[fields.girl_id].investment={};}
                  if(action==='shop'){SAVE.market.bought[fields.item_id]=1;SAVE.mats.card_stone_sr-=60}
                  return {drops:['已确认']};
                };
                document.querySelector('#app').classList.remove('hidden');
                document.querySelector('#title-screen').classList.add('hidden');
                nav('page-gacha');
            }""", configs)
            shelf = page.locator(".summon-ledger")
            assert shelf.count() == 1, {"errors": errors, "scriptFailures": script_failures, "body": page.locator("#gacha-extra").inner_text(), "rules": page.evaluate("cardExchangeRules()")}
            shelf.scroll_into_view_if_needed()
            if not mobile:
                shelf.screenshot(path=str(path/"cards-01-points.png"))
            shelf.locator("button.ready").click()
            choices=page.locator("#modal-box .summon-choices")
            assert choices.locator("button").count()==11
            assert choices.get_by_role("button",name="荻望实",exact=False).count()==1
            assert choices.get_by_role("button",name="翟详生",exact=False).count()==1
            if mobile:
                page.locator("#modal-box").screenshot(path=str(path/"cards-02-selection.png"))
            choices.get_by_role("button",name="翟详生",exact=False).click()
            label_above_button_frame(page.get_by_role("button",name="重新选择",exact=True))
            page.get_by_role("button",name="重新选择",exact=True).click()
            choices.get_by_role("button",name="荻望实",exact=False).click()
            label_above_button_frame(page.get_by_role("button",name="确认领取",exact=True))
            page.get_by_role("button",name="确认领取",exact=True).click()
            page.evaluate("openGameMarket('card')")
            item=page.locator(".shop-item").filter(has_text="剑华")
            assert item.count()==1
            item.locator("button").click()
            if not mobile:
                page.locator("#modal-box").screenshot(path=str(path/"cards-03-shop.png"))
            page.get_by_role("button",name="确认兑换",exact=True).click()
            assert item.locator("button").is_disabled()
            page.evaluate("openWorkshop('c11')")
            page.get_by_role("button",name="重生 · 查看返还",exact=True).click()
            assert "斥候札记 ×2" in page.locator("#modal-box").inner_text()
            label_above_button_frame(page.get_by_role("button",name="确认重生",exact=True))
            if mobile:
                page.locator("#modal-box").screenshot(path=str(path/"cards-04-rebirth.png"))
            page.get_by_role("button",name="确认重生",exact=True).click()
            assert page.evaluate("SAVE.girls.c11.level")==1
            actions=page.evaluate("cardRequests")
            assert [r["action"] for r in actions]==["summon_chest","summon_choice","shop","card_rebirth"],actions
            assert actions[1]["fields"]=={"girl_id":"xs140"}
            assert not errors, errors
            results.append({"width":page.viewport_size["width"],"actions":actions,"choices":11,"errors":errors})
            page.close()
        browser.close()
    server.shutdown()
    (OUT/"cards-browser.json").write_text(json.dumps({"profile":"synthetic","runs":results},ensure_ascii=False,indent=2)+"\n",encoding="utf-8")
if __name__=="__main__":
    run()
