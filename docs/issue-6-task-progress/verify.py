"""Verify archived mobile evidence and local report links without opening a browser."""

import argparse
import hashlib
import json
from pathlib import Path
import re
import struct
import subprocess
from urllib.parse import unquote, urlsplit


HERE = Path(__file__).resolve().parent
ROOT = HERE.parents[1]
BASE = '8877d515dcb59b481709a266d25ea9e156a57213'


def require(condition, message):
    if not condition:
        raise ValueError(message)


def check_screens(directory, expected):
    report = json.loads((directory / 'browser.json').read_text(encoding='utf-8'))
    recorded = set()
    for run in report.get('runs', {'single': report}).values():
        require(not run.get('errors', run.get('page_errors')), f'{directory.name}: browser error')
        for step in run['steps']:
            name = step.get('file')
            if not name:
                continue
            require(name == Path(name).name and name not in recorded, f'Invalid or duplicate screenshot: {name}')
            require(step.get('width', step.get('viewport')) == step['document_width'] == 390, f'{name}: viewport')
            data = (directory / name).read_bytes()
            require(data[:16] == b'\x89PNG\r\n\x1a\n\0\0\0\rIHDR' and struct.unpack('>II', data[16:24]) == (390, 844), f'{name}: PNG dimensions')
            require(len(data) == step['bytes'] and hashlib.sha256(data).hexdigest() == step['sha256'], f'{name}: changed bytes')
            recorded.add(name)
    require(len(recorded) == expected and recorded == {path.name for path in directory.glob('*.png')}, f'{directory}: screenshot set')
    return report


def check_sources(report, current):
    matrix = json.loads((HERE / 'lineup-matrix.json').read_text(encoding='utf-8'))
    for label, run in report['runs'].items():
        key = ('baseline' if label == 'before' else 'current') + '_dispatch_sha256_lf'
        require(matrix[key] == run['served_text_sha256_lf']['js/dispatch.js']['game_source'], f'{label}: matrix and capture describe different pages')
        if label == 'after' and not current:
            continue
        for name, entry in run['served_text_sha256_lf'].items():
            source = (ROOT / name).resolve()
            require(source.is_relative_to(ROOT), f'Not a game source: {name}')
            data = subprocess.check_output(['git', 'show', f'{BASE}:{name}'], cwd=ROOT) if label == 'before' else source.read_bytes()
            require(hashlib.sha256(data.replace(b'\r\n', b'\n')).hexdigest() == entry['game_source'], f'{label}: {name} no longer matches the capture')


def check_links():
    count = 0
    for document in HERE.rglob('*.md'):
        for link in re.findall(r'\]\(([^\s)]+)\)', document.read_text(encoding='utf-8')):
            target = urlsplit(link)
            if target.scheme or not target.path:
                continue
            path = (document.parent / unquote(target.path)).resolve()
            require(path.is_relative_to(ROOT) and path.is_file(), f'{document.name}: broken local link {link}')
            count += 1
    return count


if __name__ == '__main__':
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--current', action='store_true', help='also compare the fixed-UI capture to the current worktree')
    args = parser.parse_args()
    issue = check_screens(HERE / 'browser', 9)
    check_screens(HERE / 'world' / 'browser', 7)
    check_screens(HERE / 'daily' / 'browser', 2)
    check_sources(issue, args.current)
    print(f'18 screenshots, {check_links()} local report links, baseline' + (' and current' if args.current else '') + ' game source hashes verified.')
