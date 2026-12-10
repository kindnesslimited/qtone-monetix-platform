import assert from "node:assert/strict";
import test from "node:test";
import { BROWSER_BACKING_SCALE, browserRenderDensity } from "./browser-render-density";

test("phone and desktop capture never enlarge pixels beyond the backing store", () => {
  for (const size of [{ width: 390, height: 700 }, { width: 1280, height: 720 }, { width: 3840, height: 2160 }]) {
    for (const requested of [undefined, 1, 2, 3, 10, Infinity]) {
      const ratio = browserRenderDensity(size, requested);
      assert.ok(ratio > 0 && ratio <= BROWSER_BACKING_SCALE);
      assert.ok(size.width * ratio <= 3840);
      assert.ok(size.height * ratio <= 4096);
      assert.ok(size.width * size.height * ratio * ratio <= 3840 * 2160 + 0.01);
    }
  }
  assert.equal(browserRenderDensity({ width: 390, height: 844 }, 3), 2);
  assert.equal(browserRenderDensity({ width: 1440, height: 900 }, 1), 1);
});
