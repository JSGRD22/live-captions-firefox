const { test } = require("node:test");
const assert = require("node:assert/strict");
const { load } = require("./helpers.cjs");
const { LiveCaptions: common } = load(["common.js"]);

test("settings reject unknown input and clamp numeric bounds", () => {
  const saved = common.settings({ source: "system", language: "unknown", fontSize: 100, transparency: -30 });
  assert.equal(saved.source, "media");
  assert.equal(saved.language, "en-US");
  assert.equal(saved.fontSize, 64);
  assert.equal(saved.transparency, 0);
  assert.equal(common.settings({ fontSize: NaN }).fontSize, 24);
  assert.equal(common.settings({ transparency: "80" }).transparency, 20);
  assert.equal(common.settings(null).source, "media");
  assert.equal(common.settings({ source: "microphone", language: "zh-TW" }).language, "zh-TW");
});

test("defaults centre the overlay near the bottom", () => {
  const g = common.geometry(null, { width: 1200, height: 800 });
  assert.equal(g.x + g.width / 2, 600);
  assert.equal(g.y + g.height, 768);
});

test("stored geometry stays reachable across small or changed viewports", () => {
  for (const [width, height] of [[1920, 1080], [320, 200], [100, 60], [1, 1]]) {
    for (const saved of [null, {}, { x: -999, y: 2000, width: 4000, height: 4000 }, { x: 1, y: 1, width: -1, height: -1 }]) {
      const g = common.geometry(saved, { width, height });
      assert.ok(g.x >= 0 && g.y >= 0);
      assert.ok(g.width > 0 && g.height > 0);
      assert.ok(g.x + g.width <= width);
      assert.ok(g.y + g.height <= height);
    }
  }
});

test("language labels exist in all shipped catalogs", () => {
  const { readFileSync } = require("node:fs");
  const { root } = require("./helpers.cjs");
  for (const locale of ["en", "zh_CN", "zh_TW"]) {
    const messages = JSON.parse(readFileSync(`${root}/extension/_locales/${locale}/messages.json`, "utf8"));
    for (const [, key] of common.LANGUAGES) assert.ok(messages[key]?.message);
  }
});
