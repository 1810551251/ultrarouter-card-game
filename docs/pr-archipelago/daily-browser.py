from functools import partial
from http.server import SimpleHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
from threading import Thread
import argparse
import json
from playwright.sync_api import sync_playwright

parser = argparse.ArgumentParser()
parser.add_argument("--root", type=Path, default=Path(__file__).resolve().parents[2])
parser.add_argument("--out", type=Path)
args = parser.parse_args()
root = args.root.resolve()
out = (args.out or root.parent / "archipelago-evidence").resolve()
assert not out.is_relative_to(root), "Review screenshots must be outside the source checkout."
out.mkdir(parents=True, exist_ok=True)
shots = out / "screenshots"
shots.mkdir(exist_ok=True)
rules = json.loads((root / "backend/model/gacha_captain.json").read_text(encoding="utf8"))
items = json.loads((root / "backend/model/gacha_items.json").read_text(encoding="utf8"))

class Quiet(SimpleHTTPRequestHandler):
    def log_message(self, *_):
        pass

server = ThreadingHTTPServer(("127.0.0.1", 0), partial(Quiet, directory=str(root)))
Thread(target=server.serve_forever, daemon=True).start()
url = "http://127.0.0.1:" + str(server.server_port)
results = []
try:
    with sync_playwright() as p:
        browser = p.chromium.launch()
        for width in (1280, 390):
            page = browser.new_page(viewport={"width": width, "height": 900}, locale="zh-CN", reduced_motion="reduce")
            errors = []
            script_failures = []
            page.on("pageerror", lambda error: errors.append(str(error)))
            page.on("requestfailed", lambda request: script_failures.append({"url": request.url, "error": request.failure}) if request.resource_type == "script" else None)
            page.on("response", lambda response: script_failures.append({"url": response.url, "status": response.status}) if response.request.resource_type == "script" and response.status >= 400 else None)
            page.route("**/api/**", lambda route: route.fulfill(status=403, body='{"success":false}'))
            page.goto(url, wait_until="networkidle")
            loaded = page.evaluate("({journal:typeof captainJournal,render:typeof renderCaptain,store:typeof Store})")
            assert loaded == {"journal": "function", "render": "function", "store": "object"}, {"loaded": loaded, "errors": errors, "scriptFailures": script_failures}
            page.evaluate("""data => {
                Store.sessionEpoch=10;Store.authUserId=7;Store.ready=()=>true;
                Store.serverNow=()=>Date.parse('2026-12-02T10:00:00Z');
                Store.profile={captain_rules:data.rules,items:data.items};
                const progress=Object.fromEntries(data.rules.tasks.map(task=>[task.id,task.target]));
                SAVE={captain:{level:60,xp:80},gold:4500,token:120,stamina:80,staminaMax:120,
                    girls:{c01:{star:1,level:50}},squad:['c01'],mats:{},cleared:{},stars:{},
                    daily:{date:'2026-12-02',tokenGained:0,captain_log:{edition:1,progress,claimed:{},supplies:{},chests:{}}}};
                window.dailyRequests=[];
                Store.mutate=async(action,fields)=>{
                    dailyRequests.push({action,fields});
                    if(action==='captain_chest') SAVE.daily.captain_log.chests[fields.item_id.split(':')[1]]=true;
                    return {drops:['奖励已确认']};
                };
                document.getElementById('title-screen').classList.add('hidden');
                document.getElementById('app').classList.remove('hidden');
                nav('page-captain');
            }""", {"rules": rules, "items": items})
            assert page.locator("[data-captain-duty]").count() == 15, {"errors": errors, "scriptFailures": script_failures, "body": page.locator("#captain-body").inner_text(), "journal": page.evaluate("typeof captainJournal==='function' ? captainJournal() : null")}
            assert "175/175" in page.locator("#captain-chests").inner_text()
            assert page.locator("[data-captain-chest]").count() == 6
            page.locator(".captain-chest-vault").scroll_into_view_if_needed()
            page.screenshot(path=str(shots / f"daily-{width}.png"))
            page.locator('[data-captain-chest="150"]').click()
            assert page.locator('[data-captain-chest="150"]').is_disabled()
            requests = page.evaluate("dailyRequests")
            assert requests == [{"action": "captain_chest", "fields": {"item_id": "2026-12-02:150"}}]
            page.evaluate("""() => {Store.serverNow=()=>Date.parse('2026-12-02T16:00:01Z');renderCaptain()}""")
            assert page.locator('[data-captain-chest="125"]').is_disabled()
            assert not errors, errors
            assert not script_failures, script_failures
            overflow = page.evaluate("document.documentElement.scrollWidth > innerWidth")
            assert not overflow
            results.append({"width": width, "tasks": 15, "points": 175, "chests": 6, "duplicateButtonBlocked": True, "midnightBlocked": True, "horizontalOverflow": False, "errors": errors, "scriptFailures": script_failures, "requests": requests})
            page.close()
        browser.close()
finally:
    server.shutdown()
(out / "daily-browser.json").write_text(json.dumps({"profile": "synthetic UI fixtures", "runs": results}, ensure_ascii=False, indent=2) + "\n", encoding="utf8")
