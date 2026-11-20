import assert from "node:assert/strict";
import test from "node:test";
import { readFileSync } from "node:fs";

const css = readFileSync("src/components/CreatorEarningsOverview.css", "utf8");
function palette(selector: string) {
  const start = css.indexOf(`${selector} {`);
  assert.ok(start >= 0, `Missing palette: ${selector}`);
  const block = css.slice(start, css.indexOf("}", start));
  return Object.fromEntries([...block.matchAll(/--qeo-([\w-]+):\s*(#[0-9a-f]{6})/gi)]
    .map(match => [match[1], match[2]]));
}
function luminance(hex: string) {
  const values = hex.slice(1).match(/../g)!.map(v => parseInt(v, 16) / 255)
    .map(v => v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4);
  return values[0] * 0.2126 + values[1] * 0.7152 + values[2] * 0.0722;
}
function contrast(foreground: string, background: string) {
  const a = luminance(foreground), b = luminance(background);
  return (Math.max(a, b) + 0.05) / (Math.min(a, b) + 0.05);
}
for (const selector of [".qeo", 'html[data-platform="monetix"] .qeo', 'html[data-platform="monetix"].dark .qeo']) {
  test(`${selector}: financial values and supporting text meet AA contrast`, () => {
    const p = palette(selector);
    for (const [foreground, background] of [
      [p.ink, p.paper], [p.muted, p.paper], [p.ink, p.mint], ["#ffffff", p.green],
    ]) assert.ok(contrast(foreground, background) >= 4.5, `${foreground} on ${background} must remain readable`);
  });
}
