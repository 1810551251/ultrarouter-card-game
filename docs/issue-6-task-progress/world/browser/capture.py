"""Capture the limited-ticket flow on the isolated world-demo loopback fixture."""

import argparse
import base64
import hashlib
import json
import os
from pathlib import Path
import runpy
import tempfile
import time


HERE = Path(__file__).resolve().parent
TOOLS = runpy.run_path(str(HERE.parents[1] / 'browser/capture.py'))
PULL = '[data-world-action="world_pull"][data-count="1"]'
CHEST = '[data-world-action="world_chest"][data-count="3"]'
SYNTH = '#modal-mask:not(.hidden) button[onclick^="unlockShardGirl"]'


class WorldBrowser(TOOLS['Browser']):
    def read_receipts(self):
        for request_id, entry in list(self.posts.items()):
            if not entry.get('complete') or 'receipt' in entry:
                continue
            item = self.call('Network.getResponseBody', requestId=request_id)
            wrapped = json.loads(base64.b64decode(item['body']) if item['base64Encoded'] else item['body'])
            assert wrapped['success'] and entry['endpoint'] == 'action'
            data = wrapped['data']
            own = data['save']['girls'].get(self.hero, {})
            entry['receipt'] = {'revision': data['revision'], 'tickets': data['save']['mats'].get('limited_ticket', 0),
                                'star': own.get('star', 0), 'shards': own.get('shards', 0), 'drops': data.get('drops', [])}

    def enter_pool(self, origin):
        self.visit(origin, 'gacha')
        self.tap('[data-draw-pool="world"]')
        self.wait("!!document.querySelector('[data-world-action=world_pull]')")
        self.hero = self.evaluate('currentWorldPool().view.hero')

    def capture(self, filename, selector):
        ref = 'document.querySelector(' + json.dumps(selector) + ')'
        self.wait(f'!!{ref}')
        self.evaluate(f"{ref}.scrollIntoView({{block:'center',inline:'nearest',behavior:'instant'}})")
        time.sleep(.2)
        record = self.evaluate('''(()=>{const view=currentWorldPool().view, own=SAVE.girls[view.hero]||{};
          return {week:view.week,hero:view.hero,open:view.open,points:view.me.points,claimed_mask:view.me.chest_mask||0,
            hero_star:own.star||0,hero_shards:own.shards||0,tickets:SAVE.mats.limited_ticket||0,gold:SAVE.gold,token:SAVE.token,
            visible:TEXT.innerText.trim(),rank_rows:view.board.map(row=>({rank:row.rank,name:row.name,self:row.self})),
            viewport:innerWidth,document_width:document.documentElement.scrollWidth}})()'''.replace('TEXT', ref))
        assert record['viewport'] == record['document_width'] == 390
        self.read_receipts()
        encoded = base64.b64decode(self.call('Page.captureScreenshot', format='png', fromSurface=True)['data'])
        (HERE / filename).write_bytes(encoded)
        self.shots.append({**record, 'file': filename, 'bytes': len(encoded), 'sha256': hashlib.sha256(encoded).hexdigest()})
        return record


def walkthrough(page, origin):
    page.enter_pool(origin)
    start = page.capture('01-featured-pool.png', '#artifact-draw .ws-draw-head')
    assert start['open'] and (start['tickets'], start['hero_star'], start['hero_shards'], start['points']) == (1, 0, 79, 2)
    assert page.evaluate("document.querySelector('[data-world-action=world_pull][data-count=\"10\"]').disabled")
    page.tap(PULL)
    page.wait('currentWorldPool().view.me.points===3 && !currentWorldPool().busy && !currentWorldPool().pending')
    page.tap(PULL)
    rolled = page.capture('02-single-fragment.png', '#artifact-draw .ws-draw-controls')
    assert (rolled['tickets'], rolled['hero_shards'], rolled['hero_star']) == (0, 80, 0)
    assert (rolled['token'], rolled['gold']) == (start['token'], start['gold'])
    page.tap('[data-world-action="card"]')
    eligible = page.capture('03-manual-synthesis.png', SYNTH)
    assert '合成召唤' in eligible['visible'] and '80' in eligible['visible']
    assert page.evaluate("document.querySelector('#modal-box').innerText.includes('强者世界轮值碎片')")
    page.tap(SYNTH)
    page.wait("SAVE.girls[currentWorldPool().view.hero].star===3 && !!document.querySelector('#modal-mask:not(.hidden) [data-workshop-frame]')")
    owned = page.capture('04-summoned-hero.png', '#modal-box .ws-head')
    assert (owned['hero_star'], owned['hero_shards']) == (3, 0)
    page.tap('#modal-mask .mb-close')
    current_chest = CHEST + '[data-week=' + json.dumps(start['week']) + ']'
    page.tap(current_chest)
    page.wait("currentWorldPool().view.me.chest_mask===1 && !currentWorldPool().pending")
    page.enter_pool(origin)
    page.tap(current_chest)
    chest = page.capture('05-chest-and-ranking.png', '#artifact-draw .ws-grade-loot')
    assert chest['claimed_mask'] == 1 and chest['hero_shards'] == 2 and any(row['self'] for row in chest['rank_rows'])
    assert page.evaluate("document.querySelector('#artifact-draw').innerText.includes('（我）')")
    previous = page.evaluate('currentWorldPool().view.previous.week')
    rank = '[data-world-action="world_rank"][data-week=' + json.dumps(previous) + ']'
    page.tap(rank)
    page.wait('!currentWorldPool().pending && !currentWorldPool().busy && currentWorldPool().view.unclaimed.some(row=>row.rank_claimed)')
    page.capture('06-previous-rank.png', rank)
    assert [entry['intent'].get('action') for entry in page.posts.values()] == ['world_pull', 'shard_unlock', 'world_chest', 'world_rank']


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('demo', type=TOOLS['loopback'])
    parser.add_argument('--weekend', type=TOOLS['loopback'])
    parser.add_argument('--edge', default=os.environ.get('EDGE_BINARY', 'msedge'))
    options = parser.parse_args()
    results = {'layer': 'Real mobile Edge UI. The loopback fixture, clock, standings, receipts and balances are synthetic; no Go database or live service.', 'runs': {}}
    for key, origin in [('demo', options.demo), ('calendar', options.weekend)]:
        if origin is None:
            continue
        with tempfile.TemporaryDirectory(prefix='world-review-edge-') as profile:
            assert Path(profile).resolve().parent == Path(tempfile.gettempdir()).resolve()
            page = WorldBrowser(options.edge, profile)
            try:
                if key == 'demo':
                    walkthrough(page, origin)
                else:
                    page.enter_pool(origin)
                    record = page.capture('07-weekend-rest.png', '#artifact-draw .ws-draw-head')
                    assert not record['open'] and '本期召唤已结束' in record['visible']
                    page.tap(PULL)
                    assert not page.posts
                page.read_receipts()
                assert not page.errors and all('receipt' in entry for entry in page.posts.values()), page.errors
                results['runs'][key] = {'browser': page.product, 'steps': page.shots, 'posts': list(page.posts.values()), 'errors': page.errors}
            finally:
                page.close()
    (HERE / 'browser.json').write_text(json.dumps(results, ensure_ascii=False, indent=2) + '\n', encoding='utf-8')
    print('World mobile UI checks passed.')


if __name__ == '__main__':
    main()
