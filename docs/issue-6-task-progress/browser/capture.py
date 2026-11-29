"""Capture issue 6 on two fresh, isolated loopback fixtures; requires websocket-client."""

import argparse
import base64
import hashlib
import json
import os
from pathlib import Path
import re
import subprocess
import tempfile
import time
from urllib.parse import urlsplit
from urllib.request import build_opener, ProxyHandler

import websocket


HERE = Path(__file__).resolve().parent
ROOT = HERE.parents[2]
BASE = '8877d515dcb59b481709a266d25ea9e156a57213'
CLAIM = '[data-desk-action="dispatch_contract_claim"]'
ARTICLE = '#dispatch-panel .dp-clauses .is-current'
CARD = '#owned-list [data-id="c04"]'
HTTP = build_opener(ProxyHandler({}))


def loopback(url):
    parts = urlsplit(url)
    if (parts.scheme != 'http' or parts.hostname != '127.0.0.1' or not parts.port or parts.username or
            parts.password or parts.query or parts.fragment or parts.path.rstrip('/') != '/gacha'):
        raise ValueError('Only an isolated http://127.0.0.1:PORT/gacha/ fixture is allowed')
    return url.rstrip('/') + '/'


def git(*args):
    return subprocess.check_output(['git', '-C', str(ROOT), *args])


def source_hashes(origin, baseline):
    assets = {}
    def game_source(name):
        return (git('show', f'{BASE}:{name}') if baseline else (ROOT / name).read_bytes()).replace(b'\r\n', b'\n')

    markup = game_source('index.html')
    includes = re.findall(rb'\b(?:href|src)="(js/[a-z0-9-]+\.js|[a-z0-9-]+\.css)(?:\?[^"<>]*)?"', markup)
    assert {b'js/dispatch.js', b'js/voyage.js', b'style.css'}.issubset(includes)
    for name in ['index.html', *sorted({entry.decode('ascii') for entry in includes})]:
        with HTTP.open(origin + name, timeout=10) as response:
            served = response.read().replace(b'\r\n', b'\n')
        expected = markup if name == 'index.html' else game_source(name)
        normalized = served
        if name == 'index.html' and served != expected:
            watermark = '<aside aria-label="本地模拟"(?: title="[^"<>]*")? style="[^"<>]*">本地模拟 · 虚构账号、战报和奖励</aside>'.encode()
            normalized, found = re.subn(watermark, b'', normalized, count=1)
            assert found == 1, 'Unrecognized fixture overlay'
            normalized = normalized.replace(b'aria-disabled="true" title="Offline mock"', b'href="https://github.com/QuantumNous/new-api"')
        assert normalized == expected, f'Unexpected served source: {name}'
        assets[name] = {'served': hashlib.sha256(served).hexdigest(), 'game_source': hashlib.sha256(expected).hexdigest()}
    return assets


class Browser:
    def __init__(self, executable, profile):
        self.process = subprocess.Popen([executable, '--headless=new', '--disable-gpu', '--no-first-run',
            '--no-default-browser-check', '--disable-background-networking', '--disable-extensions', '--disable-sync',
            '--no-proxy-server', '--host-resolver-rules=MAP * ~NOTFOUND, EXCLUDE 127.0.0.1', '--remote-debugging-port=0',
            '--remote-debugging-address=127.0.0.1', '--remote-allow-origins=http://127.0.0.1', f'--user-data-dir={profile}',
            'about:blank'], stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL)
        self.socket, self.serial, self.visits = None, 0, 0
        self.errors, self.posts, self.shots = [], {}, []
        try:
            deadline = time.monotonic() + 15
            while time.monotonic() < deadline:
                try:
                    port = int((Path(profile) / 'DevToolsActivePort').read_text().splitlines()[0])
                    with HTTP.open(f'http://127.0.0.1:{port}/json/list', timeout=1) as response:
                        target = next(page for page in json.load(response) if page['type'] == 'page' and page['url'] == 'about:blank')
                    self.socket = websocket.create_connection(target['webSocketDebuggerUrl'], origin='http://127.0.0.1', timeout=10)
                    break
                except (OSError, ValueError, IndexError, StopIteration):
                    time.sleep(.1)
            if not self.socket:
                raise RuntimeError('The isolated Edge page did not start')
            for name in ('Page', 'Network', 'Runtime'):
                self.call(name + '.enable')
            self.product = self.call('Browser.getVersion')['product']
            self.call('Emulation.setDeviceMetricsOverride', width=390, height=844, deviceScaleFactor=1, mobile=True)
            self.call('Emulation.setTouchEmulationEnabled', enabled=True, maxTouchPoints=5)
            self.call('Emulation.setEmulatedMedia', features=[{'name': 'prefers-reduced-motion', 'value': 'reduce'}])
        except BaseException:
            self.close()
            raise

    def close(self):
        if self.socket:
            try:
                self.socket.send(json.dumps({'id': self.serial + 1, 'method': 'Browser.close'}))
            finally:
                self.socket.close()
        try:
            self.process.wait(timeout=6)
        except subprocess.TimeoutExpired:
            self.process.terminate()
            self.process.wait(timeout=6)

    def call(self, method, **params):
        self.serial += 1
        self.socket.send(json.dumps({'id': self.serial, 'method': method, 'params': params}))
        while True:
            message = json.loads(self.socket.recv())
            if message.get('id') == self.serial:
                if 'error' in message:
                    raise RuntimeError(f'{method}: {message["error"]["message"]}')
                return message.get('result', {})
            event, payload = message.get('method'), message.get('params', {})
            if event == 'Runtime.exceptionThrown':
                self.errors.append(payload['exceptionDetails'].get('exception', {}).get('description', 'Uncaught').splitlines()[0])
            if event == 'Network.requestWillBeSent':
                request = payload['request']
                endpoint = urlsplit(request['url']).path.removeprefix('/api/user/gacha/')
                if request['method'] == 'POST' and endpoint in ('action', 'run/start', 'run/finish'):
                    fields = json.loads(request.get('postData', '{}'))
                    self.posts[payload['requestId']] = {'endpoint': endpoint, 'intent': {
                        key: fields[key] for key in ('action', 'stage', 'abandon', 'choice', 'girl_id', 'count', 'squad', 'item_id') if key in fields}}
            if event == 'Network.loadingFinished' and payload['requestId'] in self.posts:
                self.posts[payload['requestId']]['complete'] = True

    def evaluate(self, code):
        value = self.call('Runtime.evaluate', expression=code, returnByValue=True)
        if 'exceptionDetails' in value:
            raise AssertionError(value['result'].get('description', 'Browser expression failed').splitlines()[0])
        return value['result'].get('value')

    def wait(self, code):
        deadline = time.monotonic() + 15
        while time.monotonic() < deadline:
            if self.evaluate(code):
                return
            time.sleep(.07)
        raise AssertionError((code, self.evaluate("({page:document.body?.dataset.page,modal:document.querySelector('#modal-box h3')?.textContent,auth:document.querySelector('#auth-status')?.textContent})"), self.errors))

    def read_receipts(self):
        for request_id, entry in list(self.posts.items()):
            if not entry.get('complete') or 'receipt' in entry:
                continue
            body = self.call('Network.getResponseBody', requestId=request_id)
            decoded = json.loads(base64.b64decode(body['body']) if body['base64Encoded'] else body['body'])
            assert decoded['success'], entry['endpoint']
            data = decoded['data']
            contract = data['save']['daily']['dispatch'].get('contract') or {}
            summary = {key: data[key] for key in ('win', 'alive_n', 'total_n', 'rounds', 'stars') if key in data}
            summary.update({'progress': contract.get('progress'), 'claimed': contract.get('claimed', False),
                            'squad': data['save']['squad'], 'drops': data.get('drops') or []})
            if entry['endpoint'] == 'run/start':
                summary['report_roster'] = [unit['girlId'] for unit in data['result']['allies']]
            entry['receipt'] = summary

    def visit(self, origin, tab):
        self.read_receipts()
        self.visits += 1
        self.call('Page.navigate', url=f'{origin}?review={self.visits}#{tab}')
        self.wait(f"location.search==='?review={self.visits}' && document.body?.dataset.page==='page-{tab}' && !document.querySelector('#app').classList.contains('hidden')")

    def tap(self, selector):
        ref = 'document.querySelector(' + json.dumps(selector) + ')'
        self.wait(f'!!{ref}')
        point = self.evaluate('''(()=>{const el=SELECTOR;el.scrollIntoView({block:'center',inline:'nearest',behavior:'instant'});
          const rect=el.getBoundingClientRect();for(const ry of [.5,.25,.75])for(const rx of [.5,.25,.75]){
            const x=rect.left+rect.width*rx,y=rect.top+rect.height*ry;if(el.contains(document.elementFromPoint(x,y)))return {x,y}}return null})()'''.replace('SELECTOR', ref))
        assert point, f'Could not hit visible control {selector}'
        self.call('Input.dispatchTouchEvent', type='touchStart', touchPoints=[point])
        self.call('Input.dispatchTouchEvent', type='touchEnd', touchPoints=[])
        time.sleep(.12)

    def record(self, output, step, anchor, image=None):
        target = 'document.querySelector(' + json.dumps(anchor) + ')'
        self.evaluate(f"{target}.scrollIntoView({{block:'center',inline:'nearest',behavior:'instant'}})")
        time.sleep(.18)
        measures = self.evaluate('''(()=>{const row=document.querySelector('.dp-clauses .is-current'), diagnosis=row?.querySelector('[data-dispatch-lineup]'),
          claim=row?.querySelector('[data-desk-action="dispatch_contract_claim"]'), saved=SAVE.daily.dispatch.contract;
          return {width:innerWidth,document_width:document.documentElement.scrollWidth, squad:SAVE.squad,leader:saved.leader,progress:saved.progress,
            claimed:!!saved.claimed,claim_disabled:claim?.disabled??null,diagnosis:diagnosis?.dataset.dispatchLineup??null,
            displayed:TEXT.innerText.trim(),materials:{field_notes:SAVE.mats.field_notes||0,gear_plate:SAVE.mats.gear_plate||0}}})()'''.replace('TEXT', target))
        assert measures['width'] == measures['document_width'] == 390, measures
        self.read_receipts()
        row = {'step': step, **measures}
        if image:
            data = base64.b64decode(self.call('Page.captureScreenshot', format='png', fromSurface=True)['data'])
            (output / image).write_bytes(data)
            row.update(file=image, bytes=len(data), sha256=hashlib.sha256(data).hexdigest())
        self.shots.append(row)
        return row


def bureau(page, origin):
    page.visit(origin, 'squad')
    page.tap(CARD + ' .name')
    page.tap('[data-workshop-tab="dispatch"]')
    page.tap('[data-dispatch-tab="contract"]')


def swap_leader(page, origin, card, squad):
    page.visit(origin, 'squad')
    button = f'#owned-list [data-id="{card}"] .quick-toggle'
    page.tap(button)
    page.wait(f'!SAVE.squad.includes({json.dumps(card)})')
    page.tap(button)
    page.wait('JSON.stringify(SAVE.squad)===' + json.dumps(json.dumps(squad, separators=(',', ':'))))


def stage(page, origin, point):
    page.visit(origin, 'stage')
    page.tap(f'[data-voy-point="{point}"]')
    page.wait(f'!!document.querySelector(\'[data-voy-detail="{point}"]\')')


def exercise(page, origin, output, baseline):
    swap_leader(page, origin, 'c04', ['c01', 'c04'])
    bureau(page, origin)
    page.tap('[data-desk-action="contract_sign"][data-desk-key="courier"]')
    page.wait("!!document.querySelector('.dp-clauses .is-current') && SAVE.daily.dispatch.contract?.id==='courier'")
    signed = page.record(output, 'signed, wrong actual leader', ARTICLE, '01-before-wrong-leader.png' if baseline else '02-after-wrong-leader.png')
    assert signed['leader'] == 'c04' and signed['squad'] == ['c01', 'c04'] and signed['progress'] == 0 and signed['claim_disabled']
    assert signed['diagnosis'] == (None if baseline else 'leader'), signed
    swap_leader(page, origin, 'c01', ['c04', 'c01'])
    bureau(page, origin)
    ready = page.record(output, 'formation corrected, not yet credited', ARTICLE)
    assert ready['progress'] == 0 and ready['diagnosis'] == (None if baseline else 'ready')
    stage(page, origin, 'v1s1')
    page.tap('[data-voy-start="v1s1"]')
    page.wait("!!document.querySelector('#modal-mask:not(.hidden) .res-cond') && SAVE.daily.dispatch.contract?.progress===1")
    first = page.record(output, 'manual victory receipt', '#modal-box .mb-scroll', None if baseline else '03-manual-report.png')
    assert '全员存活 2/2' in first['displayed'] and '1/2' in first['displayed']
    bureau(page, origin)
    pending = page.record(output, 'one report, cannot claim', ARTICLE, None if baseline else '04-one-of-two.png')
    assert pending['claim_disabled'] and pending['progress'] == 1
    stage(page, origin, 's1')
    assert not page.evaluate("document.querySelector('[data-voy-sweep=\"1\"]').disabled")
    explanation = page.record(output, 'three-star story sweep explanation', '.voy-sweep', None if baseline else '05-sweep-rules.png')
    assert ('不计战斗任务' if baseline else '逐场验战报') in explanation['displayed']
    if not baseline:
        assert '每成功扫荡一次，计入每日「三程巡航」一次' in explanation['displayed']
    prior = page.evaluate('Store.revision')
    page.tap('[data-voy-sweep="1"]')
    page.wait(f'Store.revision>{prior} && !Store.mutationBusy')
    bureau(page, origin)
    following = page.record(output, 'after identical one-sweep intent', ARTICLE, '06-before-after-sweep.png' if baseline else '07-ready-to-claim.png')
    assert following['progress'] == (1 if baseline else 2) and following['claim_disabled'] == baseline
    if baseline:
        return
    page.tap(CLAIM)
    page.wait("SAVE.daily.dispatch.contract.claimed && document.querySelector('[data-desk-action=\"dispatch_contract_claim\"]').disabled")
    bureau(page, origin)
    page.tap(CLAIM)
    time.sleep(.25)
    final = page.record(output, 'full reload, second touch on claimed button', ARTICLE, '08-claimed-after-reload.png')
    assert final['claimed'] and final['claim_disabled'] and final['progress'] == 2
    assert {key: final['materials'][key] - following['materials'][key] for key in final['materials']} == {'field_notes': 2, 'gear_plate': 4}
    assert sum(row['intent'].get('action') == 'dispatch_contract_claim' for row in page.posts.values()) == 1
    page.visit(origin, 'stage')
    page.tap('.voy-port-menu summary')
    page.tap('[data-voy-port="resources"]')
    page.tap('[data-voy-point="res_salvage"]')
    briefing = '[data-difficulty-key="res_salvage"]'
    page.wait('!!document.querySelector(' + json.dumps(briefing) + ')')
    detail = page.record(output, 'late resource dungeon briefing before spending stamina', briefing, '09-salvage-briefing.png')
    assert all(text in detail['displayed'] for text in ('危境', '时系克制', '反伤', '2.98')), detail['displayed']


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('before', type=loopback)
    parser.add_argument('after', type=loopback)
    parser.add_argument('--edge', default=os.environ.get('EDGE_BINARY', 'msedge'))
    parser.add_argument('--out', type=Path, default=HERE)
    args = parser.parse_args()
    assert args.before != args.after, 'Use separate freshly initialized mock instances'
    args.out.mkdir(parents=True, exist_ok=True)
    results = {'layer': 'Real Edge, real game UI, independent loopback fixtures. No Go/DB/production execution.',
               'receipt_source': 'The fixture supplies fixed deterministic ally reports and models the old/new sweep policies. Only UI behavior, requests and rendering are observed here.',
               'viewport': {'width': 390, 'height': 844, 'dpr': 1, 'touch': True}, 'runs': {}}
    for label, origin in [('before', args.before), ('after', args.after)]:
        baseline = label == 'before'
        assets = source_hashes(origin, baseline)
        with tempfile.TemporaryDirectory(prefix='issue6-edge-') as profile:
            assert Path(profile).resolve().parent == Path(tempfile.gettempdir()).resolve()
            page = Browser(args.edge, profile)
            try:
                exercise(page, origin, args.out, baseline)
                page.read_receipts()
                assert not page.errors and all('receipt' in entry for entry in page.posts.values()), page.errors
                finish = next(row['receipt'] for row in page.posts.values() if row['endpoint'] == 'run/finish')
                assert finish['win'] and finish['alive_n'] == finish['total_n'] == 2
                results['runs'][label] = {'head_at_capture': BASE if baseline else git('rev-parse', 'HEAD').decode().strip(),
                    'served_text_sha256_lf': assets, 'browser': page.product, 'steps': page.shots,
                    'requests': list(page.posts.values()), 'page_errors': page.errors}
            finally:
                page.close()
    (args.out / 'browser.json').write_text(json.dumps(results, ensure_ascii=False, indent=2) + '\n', encoding='utf-8')
    print('Verified both mobile walkthroughs, saved nine screenshots and browser.json.')


if __name__ == '__main__':
    main()
