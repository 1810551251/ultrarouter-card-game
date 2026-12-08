"""Fixed-grid export only; no image inspection, detection, or content analysis."""
from pathlib import Path
import json
from PIL import Image

root = Path(__file__).resolve().parents[1]
folder = root / 'assets/ui/gold-lottery'
manifest = {'service': 'Magpie 生图小站', 'model': 'llm-lyzm-xyz-406/gpt-image-2.6',
            'date': '2026-12-06', 'visual_inspection': False, 'exports': []}
with Image.open(folder / 'machine-source.webp') as source:
    source.convert('RGB').resize((768, 768), Image.Resampling.LANCZOS).save(folder / 'machine.webp', quality=88)
    manifest['exports'].append({'file': 'machine.webp', 'source': 'machine-source.webp', 'source_size': source.size, 'task': 'image-28108-5'})
with Image.open(folder / 'rewards-source.webp') as source:
    names = [f'reward-{i}' for i in range(1, 8)] + ['coin', 'capsule']
    width, height = source.size
    for i, name in enumerate(names):
        x, y = i % 3, i // 3
        box = (round(x * width / 3), round(y * height / 3), round((x + 1) * width / 3), round((y + 1) * height / 3))
        source.crop(box).convert('RGB').resize((256, 256), Image.Resampling.LANCZOS).save(folder / f'{name}.webp', quality=88)
        manifest['exports'].append({'file': f'{name}.webp', 'source': 'rewards-source.webp', 'crop': box, 'task': 'image-28108-6'})
(folder / 'manifest.json').write_text(json.dumps(manifest, ensure_ascii=False, indent=2) + '\n', encoding='utf-8')
print(json.dumps({'exported': len(manifest['exports']), 'visual_inspection': False}))
