"""Exercise the real mobile UI against a fresh synthetic loopback economy fixture, not a Go database."""

import argparse
import base64
import hashlib
import json
import os
from pathlib import Path
import runpy
import tempfile


HERE = Path(__file__).resolve().parent
TOOLS = runpy.run_path(str(HERE.parents[1] / 'browser/capture.py'))


class EconomyBrowser(TOOLS['Browser']):
    def read_receipts(self):
        for request, row in list(self.posts.items()):
            if 'receipt' in row or not row.get('complete'):
                continue
            blob = self.call('Network.getResponseBody', requestId=request)
            response = json.loads(base64.b64decode(blob['body']) if blob['base64Encoded'] else blob['body'])
            assert response['success'] and row['endpoint'] == 'action'
            result = response['data']
            save = result['save']
            row['receipt'] = dict(revision=result['revision'], token=save['token'], arena_coin=save['mats'].get('arena_coin', 0),
                                  packs_30=save['mats'].get('stamina_pack_30', 0), packs_60=save['mats'].get('stamina_pack_60', 0),
                                  payment=result.get('artifact_payment'), loot=result.get('artifact_loot'), drops=result.get('drops', []))

    def observe(self, step, target, filename=None):
        ref = 'document.querySelector(' + json.dumps(target) + ')'
        self.wait(f'!!{ref}')
        self.evaluate(f"{ref}.scrollIntoView({{block:'center',behavior:'instant'}})")
        state = self.evaluate(f'''({{page:document.body.dataset.page, width:innerWidth, document_width:document.documentElement.scrollWidth,
            visible:{ref}.innerText, token:SAVE.token, tickets:[SAVE.mats.gem_ticket,SAVE.mats.chip_ticket], free:SAVE.daily.artifact_free,
            boxes:SAVE.daily.captain_log.chests, arena_coin:SAVE.mats.arena_coin, pack_30:SAVE.mats.stamina_pack_30,
            pack_60:SAVE.mats.stamina_pack_60||0, sold:!!SAVE.market.bought.arena_pack_60}})''')
        assert state['width'] == state['document_width'] == 390
        self.read_receipts()
        if filename:
            data = base64.b64decode(self.call('Page.captureScreenshot', format='png', fromSurface=True)['data'])
            (HERE / filename).write_bytes(data)
            state.update(file=filename, sha256=hashlib.sha256(data).hexdigest(), bytes=len(data))
        self.shots.append({'step': step, **state})
        return state


def walk(page, origin):
    page.visit(origin, 'captain')
    page.wait("document.querySelector('aside[aria-label=本地模拟]') && Store.ready() && SAVE.daily.captain_log")
    chest = '[data-captain-chest="25"]'
    initial = page.observe('30 points: one of four chests available', 'section[aria-label="每日任务积分宝箱"]', '01-earned-points.png')
    assert '30 / 100' in initial['visible'] and not page.evaluate(f'document.querySelector({json.dumps(chest)}).disabled')
    assert page.evaluate("document.querySelector('[data-captain-chest=\"50\"]').disabled")
    page.tap(chest)
    page.wait("!!SAVE.daily.captain_log.chests['25'] && !Store.mutationBusy")
    assert page.evaluate('SAVE.token') == initial['token']
    page.tap(chest)
    page.wait("document.body.dataset.page==='page-mail' && document.querySelector('[data-mail-claim]')?.dataset.mailClaim.endsWith(':chest-25')")
    page.observe('dated chest attachment: token and pack not yet credited', '.mail-letter')
    page.tap('[data-mail-claim]')
    page.wait(f"SAVE.token==={initial['token'] + 5} && !Store.mutationBusy")
    assert page.evaluate('SAVE.mats.stamina_pack_30') == initial['pack_30'] + 1
    page.visit(origin, 'gacha')
    for pool, ticket in [('gems', 'gem_ticket'), ('chips', 'chip_ticket')]:
        page.tap(f'[data-draw-pool="{pool}"]')
        free = '[data-artifact-payment="free"]'
        page.wait("!!document.querySelector('[data-artifact-payment=free]')")
        assert page.evaluate("document.querySelector('[data-artifact-payment=ticket]').disabled")
        page.tap(free)
        page.wait(f"SAVE.daily.artifact_free.{ticket} && document.querySelector('[data-artifact-payment=free]').disabled && !Store.mutationBusy")
        method, count = ('token', 1) if pool == 'gems' else ('ticket', 10)
        before = page.evaluate(f'[SAVE.token,SAVE.mats.{ticket}]')
        page.tap(f'[data-artifact-payment="{method}"][data-artifact-draw="{count}"]')
        expected = [before[0]-8, before[1]] if method == 'token' else [before[0], before[1]-10]
        page.wait(f"SAVE.token==={expected[0]} && SAVE.mats.{ticket}==={expected[1]} && !Store.mutationBusy")
        page.wait("!!document.querySelector('[data-receipt-item]')")
        page.observe(f'{pool}: free then {count} paid by {method}', '.ws-draw-receipt')
    page.visit(origin, 'shop')
    page.tap('[data-market-shop="arena"]')
    offer = '[data-market-offer="arena_pack_60"]'
    page.wait(f'!!document.querySelector({json.dumps(offer)})')
    before = page.observe('arena personal stock starts at one', offer)
    page.tap(offer + ' button')
    page.tap('#modal-mask:not(.hidden) .gbtn-primary')
    page.wait(f"SAVE.mats.arena_coin==={before['arena_coin'] - 62} && document.querySelector('{offer} button').disabled && !Store.mutationBusy")
    sold = page.observe('spent 62 arena coins: last 60-stamina pack sold out', offer, '02-personal-sold-out.png')
    assert '本期已售罄' in sold['visible'] and sold['pack_60'] == before['pack_60'] + 1
    page.tap('[data-market-refresh="arena"]')
    page.tap('#modal-mask:not(.hidden) .gbtn-primary')
    page.wait(f"SAVE.token==={sold['token']-180} && !document.querySelector('{offer} button').disabled && !Store.mutationBusy")
    renewed = page.observe('paid personal refresh restores that same offer', offer)
    assert renewed['arena_coin'] == sold['arena_coin'] and not renewed['sold']
    page.read_receipts()
    draws = [entry for entry in page.posts.values() if entry['intent']['action'] in ('draw_gems', 'draw_chips')]
    assert all(sum(item['quantity'] for item in entry['receipt']['loot']) == entry['intent']['count'] for entry in draws)
    receipts = [entry['receipt']['payment'] for entry in draws]
    assert receipts == [{'resource': 'free', 'amount': 0}, {'resource': 'token', 'amount': 8}, {'resource': 'free', 'amount': 0}, {'resource': 'chip_ticket', 'amount': 10}]


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('origin', type=TOOLS['loopback'])
    parser.add_argument('--edge', default=os.environ.get('EDGE_BINARY', 'msedge'))
    options = parser.parse_args()
    with tempfile.TemporaryDirectory(prefix='daily-review-edge-') as profile:
        page = EconomyBrowser(options.edge, profile)
        try:
            walk(page, options.origin)
            assert not page.errors and all('receipt' in entry for entry in page.posts.values()), page.errors
            record = {'environment': 'isolated synthetic loopback, production JS, no Go/DB', 'browser': page.product,
                      'steps': page.shots, 'posts': list(page.posts.values()), 'page_errors': page.errors}
            (HERE / 'browser.json').write_text(json.dumps(record, ensure_ascii=False, indent=2) + '\n', encoding='utf-8')
            print('Mobile daily, two summon pools and personal shop walkthrough passed.')
        finally:
            page.close()


if __name__ == '__main__':
    main()
