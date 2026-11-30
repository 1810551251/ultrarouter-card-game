/* Reproduce the original SVG artwork as browser captures and lossless WebP.
 * Install playwright-core and Pillow in a disposable tool environment.
 * PLAYWRIGHT_MODULE may point to that environment's module; ART_BROWSER to Chromium.
 * No network resources are permitted while rendering. Runtime images retain their paths.
 */
const fs = require('node:fs');
const path = require('node:path');
const os = require('node:os');
const {spawnSync} = require('node:child_process');
const {chromium} = require(process.env.PLAYWRIGHT_MODULE || 'playwright-core');
const root = path.resolve(__dirname, '..');
const manifest = JSON.parse(fs.readFileSync(path.join(root, 'assets/originals/manifest.json'), 'utf8'));
const python = process.env.ART_PYTHON || 'python';
async function main() {
  const browser = await chromium.launch({headless:true, ...(process.env.ART_BROWSER ? {executablePath:process.env.ART_BROWSER} : {})});
  const temp = fs.mkdtempSync(path.join(os.tmpdir(), 'starfrost-original-art-'));
  try {
    const page = await browser.newPage({deviceScaleFactor:1});
    await page.route('**/*', route => route.abort());
    const selection = process.argv[2];
    let rendered = 0;
    for (const [i, entry] of manifest.assets.entries()) {
      if (selection && !entry.source.includes('/'+selection+'/')) continue;
      const source = path.resolve(root, entry.source), output = path.resolve(root, entry.output);
      if (!source.startsWith(root + path.sep) || !output.startsWith(root + path.sep)) throw Error('Unscoped artwork path');
      const markup = fs.readFileSync(source, 'utf8');
      if (/<(?:script|image|foreignObject)\b|(?:href|src)\s*=|url\(\s*(?!#)/i.test(markup)) throw Error('Artwork must be self-contained SVG: '+entry.source);
      await page.setViewportSize({width:entry.width,height:entry.height});
      await page.setContent('<!doctype html><meta charset="utf-8"><style>html,body{margin:0;background:transparent}svg{display:block}</style>'+markup);
      await page.evaluate(() => document.fonts.ready);
      const png = path.join(temp, i+'.png');
      await page.screenshot({path:png,omitBackground:true});
      const result = spawnSync(python, ['-c', 'from PIL import Image; import sys; Image.open(sys.argv[1]).save(sys.argv[2], "WEBP", lossless=True, method=4)',png,output], {encoding:'utf8',windowsHide:true});
      if (result.status !== 0) throw Error('WebP conversion failed: '+result.stderr);
      fs.unlinkSync(png);
      rendered++;
    }
    console.log('Rendered '+rendered+' original SVG assets.');
  } finally {
    await browser.close();
    if (fs.readdirSync(temp).length === 0) fs.rmdirSync(temp);
  }
}
main().catch(error => { console.error(error.message); process.exitCode=1; });
