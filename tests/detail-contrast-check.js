const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const test = require("node:test");
const { JSDOM } = require("jsdom");

const css = [
  "../frontend/css/base/tokens.css",
  "../frontend/css/base/style.css",
  "../frontend/css/base/components.css",
].map(file => fs.readFileSync(path.join(__dirname, file), "utf8")).join("\n");
const markup = `<div id="modal-box"><div class="mb-scroll">
  <div class="gc-head"><div class="gc-info">
    <div class="gc-desc">Character description</div>
    <div class="gc-lv">Lv1</div>
    <div class="mat-line">Crystals 0 <span>Required 20</span></div>
  </div></div>
  <div class="gc-body"><div class="gc-stats"><span>HP <b>780</b></span></div>
    <div class="gc-skills"><div>Skill damage 320%</div></div></div>
  <div class="modal-btns"><button class="gbtn" disabled><span>Upgrade</span>
    <span class="sub">40 shards + 20 materials</span></button></div>
</div></div>`;

function luminance(color) {
  const channels = color.match(/[\d.]+/g).slice(0, 3).map(Number).map(value => {
    const channel = value / 255;
    return channel <= 0.04045 ? channel / 12.92 : ((channel + 0.055) / 1.055) ** 2.4;
  });
  return channels[0] * 0.2126 + channels[1] * 0.7152 + channels[2] * 0.0722;
}

function contrast(foreground, background) {
  const a = luminance(foreground), b = luminance(background);
  return (Math.max(a, b) + 0.05) / (Math.min(a, b) + 0.05);
}

test("character details keep numeric values and explanations legible on daylight panels", t => {
  const dom = new JSDOM(`<style>${css}</style>${markup}`);
  t.after(() => dom.window.close());
  const style = selector => dom.window.getComputedStyle(dom.window.document.querySelector(selector));
  for (const selector of [".gc-stats", ".gc-stats b", ".gc-desc", ".gc-skills", ".gc-lv", ".mat-line", ".mat-line span", ".modal-btns .sub", ".gbtn:disabled"]) {
    for (const background of ["rgb(255, 253, 246)", "rgb(239, 247, 242)", "rgb(222, 239, 229)"]) {
      assert.ok(contrast(style(selector).color, background) >= 4.5,
        `${selector} must meet 4.5:1 contrast, got ${style(selector).color}`);
    }
  }
  assert.ok(parseFloat(style(".gc-stats b").fontSize) >= 18, "Attribute numbers are at least 18px");
  assert.ok(Number(style(".gc-stats b").fontWeight) >= 700, "Attribute numbers use bold type");
  assert.equal(style(".modal-btns .sub").textShadow, "none", "Costs do not have blurry dark shadows");
});
