import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

const css = readFileSync(new URL("../public/app.css", import.meta.url), "utf8");
const js = readFileSync(new URL("../public/app.js", import.meta.url), "utf8");
const rule = (sel) => (css.match(new RegExp("^\\" + sel + " \\{([^}]*)\\}", "m")) || [])[1] || "";

test("busy days scroll instead of being cut off", () => {
  // The week grid is held to the screen's height...
  assert.match(rule(".wgrid"), /grid-template-rows: minmax\(0, 1fr\)/);
  assert.match(rule(".wgrid"), /min-height: 0/);
  // ...and each day's list scrolls by touch, also on older iPad Safari.
  assert.match(rule(".wlist"), /overflow-y: auto/);
  assert.match(rule(".wlist"), /-webkit-overflow-scrolling: touch/);
  assert.match(rule(".wlist"), /min-height: 0/);
  assert.doesNotMatch(rule(".wlist"), /overflow: hidden/);
  // Every event is drawn: no "+N more" cap.
  assert.doesNotMatch(js, /\.slice\(0, *\d+\)/);
  assert.doesNotMatch(js, /"\+" *\+ *\w+ *\+ *" more/);
});

test("the hint says you can swipe, and days start at the top after the night screen", () => {
  assert.match(js, /Swipe up on a day to see more\./);
  assert.match(js, /if \(night !== wasNight\) \{ wasNight = night; scrollDaysToTop\(\); \}/);
  assert.match(js, /lists\[i\]\.scrollTop = 0/);
});
