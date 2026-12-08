"""Fixed-grid slicing only. No image viewing, content recognition or pixel analysis."""
import json
from pathlib import Path
from PIL import Image

ROOT = Path(__file__).resolve().parents[1]
ASSETS = ROOT / 'assets/ui/items'
manifest = json.loads((ASSETS/'manifest.json').read_text('utf-8'))
report = {'method':'fixed-grid coordinates only; no visual inspection','sheets':[], 'outputs':[]}
for name, columns in [('items',8),('families',8),('frames',4)]:
    source = ASSETS/f'{name}-atlas.png'
    with Image.open(source) as image:
        width,height=image.size
        assert width==height and width>=1024, (name,image.size)
        report['sheets'].append({'file':source.name,'width':width,'height':height,'columns':columns})
        cells = manifest['frames'].items() if name=='frames' else ((key,value['cell']) for key,value in manifest['sprites'].items() if value['sheet']==name)
        for key,index in cells:
            col,row=index%columns,index//columns
            bounds=(round(col*width/columns),round(row*height/columns),round((col+1)*width/columns),round((row+1)*height/columns))
            target=ASSETS/f'{"frame-" if name=="frames" else ""}{key}.webp'
            # Rectangles are prescribed by the generation prompt, never inferred from content.
            tile=image.crop(bounds).convert('RGB')
            if name=='frames':tile=tile.resize((256,256),Image.Resampling.LANCZOS)
            tile.save(target,'WEBP',quality=92,method=4)
            report['outputs'].append({'file':target.name,'cell':index,'bytes':target.stat().st_size})
(ROOT/'docs/物品图标优化/资源处理记录.json').write_text(json.dumps(report,ensure_ascii=False,indent=2)+'\n','utf-8')
print(f'Created {len(report["outputs"])} fixed-grid assets. No visual inspection performed.')
