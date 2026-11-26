const { test } = require("node:test");
const assert = require("node:assert/strict");
const { load, clock, recognition } = require("./helpers.cjs");

function setup() {
  const timers = clock();
  const Recognition = recognition();
  const statuses = [];
  const texts = [];
  const { CaptionRecognizer } = load(["recognizer.js"], timers);
  const engine = new CaptionRecognizer(Recognition, (status) => statuses.push(status), (text) => texts.push(text));
  return { engine, Recognition, statuses, texts, timers };
}

function result(text, isFinal) {
  return Object.assign([{ transcript: text }], { isFinal });
}

test("page audio passes a track; microphone mode calls start with no arguments", () => {
  const { engine, Recognition } = setup();
  const track = { readyState: "live" };
  engine.start(track, "zh-CN");
  const first = Recognition.instances[0];
  assert.equal(first.args[0], track);
  assert.equal(first.lang, "zh-CN");
  assert.equal(first.processLocally, true);
  engine.start(null, "en-US");
  assert.equal(first.aborted, true);
  assert.equal(Recognition.instances[1].args.length, 0);
  engine.stop();
});

test("interim revisions keep unchanged results without duplicating finals", () => {
  const { engine, Recognition, texts } = setup();
  engine.start(null, "en-US");
  const instance = Recognition.instances[0];
  instance.onresult({ resultIndex: 0, results: [result("Hello", true), result("there", false)] });
  instance.onresult({ resultIndex: 1, results: [result("Hello", true), result("world", false)] });
  instance.onresult({ resultIndex: 1, results: [result("Hello", true), result("world", true)] });
  assert.equal(texts[0], "Hello there");
  assert.equal(texts[1], "Hello world");
  assert.equal(texts[2], "Hello world");
  engine.stop();
});

test("session restarts retain final text and bound caption memory", () => {
  const { engine, Recognition, texts, timers } = setup();
  engine.start(null, "en-US");
  Recognition.instances[0].onresult({ resultIndex: 0, results: [result("First", true)] });
  Recognition.instances[0].onend();
  assert.equal(timers.next(), 500);
  Recognition.instances[1].onresult({ resultIndex: 0, results: [result("Second", true)] });
  assert.equal(texts.at(-1), "First Second");
  Recognition.instances[1].onresult({ resultIndex: 0, results: [result("x".repeat(2000), true)] });
  assert.ok(texts.at(-1).length <= 600);
  engine.stop();
});

test("stop cancels restarts and ignores stale event callbacks", () => {
  const { engine, Recognition, texts, timers } = setup();
  engine.start(null, "en-US");
  const old = Recognition.instances[0];
  const staleEnd = old.onend;
  const staleResult = old.onresult;
  old.onend();
  engine.stop();
  assert.equal(timers.jobs.size, 0);
  staleEnd();
  staleResult({ resultIndex: 0, results: [result("Late result", true)] });
  assert.equal(timers.jobs.size, 0);
  assert.equal(texts.length, 0);
  assert.equal(Recognition.instances.length, 1);
});

test("silence retries with bounded backoff; permission errors stop", () => {
  const { engine, Recognition, statuses, timers } = setup();
  engine.start(null, "en-US");
  for (const delay of [500, 1000, 2000, 4000, 8000, 8000]) {
    const current = Recognition.instances.at(-1);
    current.onerror({ error: "no-speech" });
    current.onend();
    assert.equal(timers.next(), delay);
  }
  assert.ok(statuses.includes("waiting"));
  Recognition.instances.at(-1).onerror({ error: "not-allowed" });
  assert.equal(statuses.at(-1), "permissionDenied");
  assert.equal(engine.run, null);
  assert.equal(timers.jobs.size, 0);
});

test("an ended media track never falls back to microphone capture", () => {
  const { engine, Recognition, statuses } = setup();
  engine.start({ readyState: "ended" }, "en-US");
  assert.equal(Recognition.instances.length, 0);
  assert.equal(statuses.at(-1), "audioEnded");
});

test("a missing-model error offers installation instead of stopping with an unavailable message", () => {
  const { engine, Recognition, statuses } = setup();
  Recognition.install = async () => true;
  engine.start(null, "zh-CN");
  Recognition.instances[0].onerror({ error: "language-not-supported" });
  assert.equal(statuses.at(-1), "modelNeeded");
  assert.equal(engine.run, null);
});

test("a synchronous missing-model exception also offers installation", () => {
  const { engine, Recognition, statuses } = setup();
  Recognition.install = async () => true;
  Recognition.prototype.start = () => { throw Object.assign(new Error(), { name: "NotSupportedError" }); };
  engine.start(null, "zh-CN");
  assert.equal(statuses.at(-1), "modelNeeded");
});
