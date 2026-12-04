from pathlib import Path
import argparse,json,threading,importlib.util,time
from http.server import ThreadingHTTPServer
parser=argparse.ArgumentParser()
parser.add_argument('--root', type=Path, default=Path(__file__).resolve().parents[2])
parser.add_argument('--out', type=Path, required=True)
args=parser.parse_args()
root=args.root.resolve()
from playwright.sync_api import sync_playwright
spec=importlib.util.spec_from_file_location('preview',root/'scripts/preview.py');m=importlib.util.module_from_spec(spec);spec.loader.exec_module(m)
class Server(ThreadingHTTPServer): request_queue_size=128
server=Server(('127.0.0.1',0),m.preview_handler(root));threading.Thread(target=server.serve_forever,daemon=True).start()
out=args.out.resolve();assert not out.is_relative_to(root), 'Screenshots must stay outside the source checkout'
out.mkdir(parents=True,exist_ok=True)
read=lambda name:json.loads((root/'backend/model/catalogs'/('gacha_'+name+'.json')).read_text(encoding='utf8'))
now=int(time.time()*1000)
save={'stamina':120,'staminaMax':120,'staminaTs':now,'token':280,'gold':1000000,'multi':1,'multiOn':False,'daily':{'date':'2026-12-04','effort_spent':{'c01':1000},'tokenGained':0,'shopBought':{}},'captain':{'level':35,'xp':280},'market':{'slot':now-1000,'next':now+3600000,'token_next':now+7200000,'bought':{}},'girls':{'c01':{'star':3,'level':35,'exp':0,'shards':0}},'squad':['c01'],'cleared':{},'stars':{},'mats':{'effort_stone':1000,'effort_advanced':1000},'pity':0,'totalPull':0,'power':12000}
profile={'save':save,'revision':1,'user_id':7,'name':'图鉴验收','quota':0,'stored':0,'active':None,'today':{'runs':0,'quota':0,'run_limit':None,'quota_limit':None},'guild':None,'captain_rules':read('captain'),'market':read('market'),'items':read('items'),'cultivation':read('cultivation'),'training':read('training'),'equipment':read('equipment')}
# Reproduce the server's currently published card offers for this synthetic profile.
exchange=read('card_exchange')
profile['market']['card_exchange']=exchange
for card in read('catalog')['GIRLS']:
    if 'world' in card.get('sources',[]) or not (card['rarity']=='SR' or card['id'] in exchange['ssr_shop']):
        continue
    profile['market']['offers'].append({'id':'card_offer_'+card['id'],'shop':'card','resource':card['id'],'amount':1,'limit':1,'price':exchange['shop_price'][card['rarity']],'currency':'card_stone_'+card['rarity'].lower()})
save['mats'].update({'card_stone_r':100,'card_stone_s':100,'card_stone_sr':120})
errors=[];missing=[];results=[]
def api(route):
    if '/auth/refresh' in route.request.url:data={'access_token':'browser-fixture-only','token_type':'Bearer','access_expires_at':time.time()+3600,'user':{'id':7},'session':{'sid':'local-browser-fixture','current':True}}
    elif '/profile' in route.request.url:data=profile
    else:data={}
    route.fulfill(json={'success':True,'data':data})
try:
    with sync_playwright() as engine:
        browser=engine.chromium.launch(headless=True)
        for name,width,height,touch in [('desktop',1440,960,False),('mobile',390,844,True),('small',320,740,True),('landscape',844,390,True)]:
            page=browser.new_page(viewport={'width':width,'height':height},is_mobile=touch,has_touch=touch,device_scale_factor=1)
            page.on('pageerror',lambda e:errors.append(str(e)))
            page.on('response',lambda response:missing.append(response.url) if response.status>=400 else None)
            page.route('**/api/**',api);page.goto(f'http://localhost:{server.server_port}/gacha/')
            page.wait_for_selector('#app:not(.hidden)');page.wait_for_selector('body[data-page="page-home"]')
            page.evaluate('openCodex("xs182")')
            page.wait_for_selector('#codex-detail[data-hero="xs182"] .cx-name')
            assert page.locator('#codex-detail .cx-name').inner_text()=='柴戎'
            assert page.locator('[data-implementation-note]').count()==1
            assert page.locator('#codex-detail [data-codex-action="unlock"]').count()==0
            page.wait_for_function('[...document.querySelectorAll("#codex-detail img")].every(i=>i.complete&&i.naturalWidth>0)')
            assert page.locator('body').evaluate('(el)=>el.scrollWidth<=innerWidth'),name
            page.screenshot(path=str(out/f'codex-shared-{name}.png'),full_page=True)
            page.locator('[data-codex-tab="sources"]').click()
            assert '暂未开放获取' in page.locator('#codex-tab-content').inner_text()
            page.evaluate('openCodex("xs029")');page.wait_for_function('[...document.querySelectorAll("#codex-detail img")].every(i=>i.complete&&i.naturalWidth>0)')
            page.locator('[data-codex-tab="story"]').click()
            assert page.locator('.cx-stat-item').count()==6
            page.screenshot(path=str(out/f'codex-cutout-{name}.png'),full_page=True)
            # All 48 new pairs are fetched by the browser, including offscreen cards.
            images=page.evaluate('''async()=>{ const rows=[]; for(const c of CODEX_PREVIEWS){for(const src of [c.img,c.battleImg]){const i=new Image();i.src=src;await i.decode();rows.push([c.id,i.naturalWidth,i.naturalHeight]);}}return rows;}''')
            assert len(images)==96
            page.evaluate('openWorkshop("c01", "training"); selectTrainingPanel("effort")')
            page.wait_for_selector('[data-effort-budget]')
            assert '每日训练不限次数' in page.locator('[data-effort-budget]').inner_text()
            assert page.evaluate('trainingQuote("c01","hp").canTrain')
            page.screenshot(path=str(out/f'effort-{name}.png'),full_page=True)
            page.evaluate('closeModal(); openGameMarket("card")')
            page.wait_for_selector('body[data-page="page-shop"] .card-shop-art')
            page.wait_for_function('[...document.querySelectorAll(".card-shop-art")].every(i=>i.complete&&i.naturalWidth>0)')
            market=page.locator('#shop-body').inner_text()
            assert '不可跨品质兑换' in market and '兑换有损耗' in market
            assert page.locator('[onclick*="card_trade_"]').count()==0
            assert page.locator('body').evaluate('(el)=>el.scrollWidth<=innerWidth'),name
            page.screenshot(path=str(out/f'card-shop-same-quality-{name}.png'),full_page=True)
            results.append({'viewport':name,'width':width,'height':height,'images_loaded':len(images),'preview_not_acquirable':True,'legacy_counter_1000_can_train':True,'same_quality_lossy_card_shop':True})
            page.close()
        browser.close()
    assert not errors,errors
    assert not missing,missing
    (out/'results.json').write_text(json.dumps({'viewports':results,'pageErrors':errors,'failedAssets':missing,'fixtureOnly':True},ensure_ascii=False,indent=2)+'\n',encoding='utf8')
    print('Browser verified 4 viewports, 96 image requests per viewport, preview boundaries and unlimited effort.')
finally:server.shutdown();server.server_close()
