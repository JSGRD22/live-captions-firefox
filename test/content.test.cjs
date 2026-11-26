const { test } = require("node:test");
const assert = require("node:assert/strict");
const { load, recognition, deferred } = require("./helpers.cjs");
const settle = () => new Promise(setImmediate);

class Track extends EventTarget {
  readyState = "live";
  end() {
    this.readyState = "ended";
    this.dispatchEvent(new Event("ended"));
  }
}

function setup(source = "media", overrides = {}) {
  const Recognition = recognition();
  Recognition.available = async () => "available";
  const messages = [];
  const changes = [];
  const stored = { settings: { source, language: "en-US" }, geometry: null };
  const track = new Track();
  let captures = 0;
  let releases = 0;
  const stream = { track, inputs: [track], release: () => { releases++; } };
  class Overlay {
    static instances = [];
    constructor(geometry, close, save, install) {
      Object.assign(this, { geometry, close, save, install });
      Overlay.instances.push(this);
    }
    apply(settings) { this.settings = settings; }
    setText(text) { this.text = text; }
    setStatus(status) { this.status = status; }
    place(geometry) { this.geometry = geometry; }
    destroy() { this.destroyed = true; }
  }
  const window = new EventTarget();
  const context = load(["common.js", "recognizer.js", "content.js"], {
    window,
    SpeechRecognition: Recognition,
    CaptionOverlay: Overlay,
    CaptionMedia: { wait: async () => { captures++; return stream; } },
    ...overrides,
    browser: {
      runtime: { id: "test", onMessage: { addListener: (fn) => messages.push(fn) } },
      storage: {
        local: {
          get: async () => stored,
          set: async (values) => { Object.assign(stored, values); },
        },
        onChanged: { addListener: (fn) => changes.push(fn) },
      },
    },
  });
  const send = (command) => messages[0]({ target: "captions", command }, { id: "test" });
  const change = (settings) => {
    stored.settings = { ...stored.settings, ...settings };
    changes[0]({ settings: { newValue: stored.settings } }, "local");
  };
  return {
    context, Recognition, Overlay, stored, stream, send, change, track, window,
    start: async () => { await send("start"); await settle(); return send("status"); },
    receive: messages[0],
    get captures() { return captures; }, get releases() { return releases; },
  };
}

test("page media routes its track to recognition and releases it on stop", async () => {
  const app = setup();
  assert.equal((await app.start()).active, true);
  assert.equal(app.Recognition.instances[0].args[0], app.track);
  assert.equal(app.captures, 1);
  assert.equal((await app.send("stop")).active, false);
  assert.equal(app.releases, 1);
  assert.equal(app.Overlay.instances[0].destroyed, true);
});

test("microphone mode does not inspect or capture page media", async () => {
  const app = setup("microphone");
  await app.start();
  assert.equal(app.captures, 0);
  assert.equal(app.Recognition.instances[0].args.length, 0);
  await app.send("stop");
});

test("a page-media error never starts the microphone", async () => {
  const app = setup("media", { CaptionMedia: { wait: async () => { throw new Error("noMedia"); } } });
  const state = await app.start();
  assert.equal(state.active, false);
  assert.equal(state.status, "noMedia");
  assert.equal(app.Recognition.instances.length, 0);
});

test("stopping during asynchronous capture disposes of the late stream", async () => {
  const pending = deferred();
  const entered = deferred();
  const app = setup("media", { CaptionMedia: { wait: () => { entered.resolve(); return pending.promise; } } });
  const start = app.start();
  await entered.promise;
  await app.send("stop");
  pending.resolve(app.stream);
  await start;
  assert.equal(app.releases, 1);
  assert.equal(app.Recognition.instances.length, 0);
  assert.equal((await app.send("status")).active, false);
});

test("stopping during a model availability check prevents a late restart", async () => {
  const app = setup();
  const pending = deferred();
  const entered = deferred();
  app.Recognition.available = () => { entered.resolve(); return pending.promise; };
  const start = app.start();
  await entered.promise;
  await app.send("stop");
  pending.resolve("available");
  await start;
  assert.equal(app.Recognition.instances.length, 0);
  assert.equal(app.releases, 0);
});

test("only an explicit download click installs a model, then starts captions", async () => {
  const app = setup();
  let installed = false;
  let installs = 0;
  app.Recognition.available = async () => installed ? "available" : "downloadable";
  app.Recognition.install = async () => { installs++; installed = true; return true; };
  const initial = await app.start();
  assert.equal(initial.status, "modelNeeded");
  assert.equal(initial.active, false);
  assert.equal(installs, 0);
  assert.equal(app.releases, 0);
  await app.Overlay.instances[0].install();
  await settle();
  assert.equal(installs, 1);
  assert.equal(app.captures, 1);
  assert.equal(app.Recognition.instances.length, 1);
  await app.send("stop");
});

test("closing during a model download prevents automatic capture afterward", async () => {
  const app = setup("microphone");
  const pending = deferred();
  app.Recognition.available = async () => "downloadable";
  app.Recognition.install = () => pending.promise;
  await app.start();
  const download = app.Overlay.instances[0].install();
  await app.send("stop");
  pending.resolve(true);
  await download;
  assert.equal(app.Recognition.instances.length, 0);
});

test("Start restores an ongoing download without installing twice", async () => {
  const app = setup("microphone");
  const pending = deferred();
  let installed = false;
  let installs = 0;
  app.Recognition.available = async () => installed ? "available" : "downloadable";
  app.Recognition.install = () => { installs++; return pending.promise; };
  await app.start();
  const download = app.Overlay.instances[0].install();
  await app.send("stop");
  assert.equal((await app.start()).status, "downloading");
  assert.equal(installs, 1);
  installed = true;
  pending.resolve(true);
  await download;
  await settle();
  assert.equal((await app.send("status")).status, "listening");
  assert.equal(app.Recognition.instances.length, 1);
  await app.send("stop");
});

test("a refused page-owned download can be retried", async () => {
  const app = setup("microphone");
  let attempts = 0;
  app.Recognition.available = async () => attempts >= 2 ? "available" : "downloadable";
  app.Recognition.install = async () => ++attempts >= 2;
  await app.start();
  await app.Overlay.instances[0].install();
  assert.equal((await app.send("status")).status, "downloadFailed");
  await app.Overlay.instances[0].install();
  await settle();
  assert.equal((await app.send("status")).status, "listening");
  await app.send("stop");
});

test("appearance changes apply live; input changes stop for explicit restart", async () => {
  const app = setup();
  await app.start();
  app.change({ fontSize: 36, transparency: 50 });
  assert.equal(app.Overlay.instances[0].settings.fontSize, 36);
  assert.equal((await app.send("status")).active, true);
  assert.equal(app.Recognition.instances.length, 1);
  app.change({ source: "microphone" });
  assert.equal((await app.send("status")).status, "settingsChanged");
  assert.equal(app.releases, 1);
  assert.equal(app.Recognition.instances[0].aborted, true);
  assert.equal(app.Recognition.instances.length, 1);
});

test("ended page audio and page navigation stop recognition", async () => {
  const app = setup();
  await app.start();
  app.track.end();
  assert.equal((await app.send("status")).status, "audioEnded");
  assert.equal(app.releases, 1);
  const mic = setup("microphone");
  await mic.start();
  mic.window.dispatchEvent(new Event("pagehide"));
  assert.equal(mic.Recognition.instances[0].aborted, true);
  assert.equal(mic.Overlay.instances[0].destroyed, true);
});

test("an unavailable API reports an error without starting capture", async () => {
  const app = setup("media", { SpeechRecognition: undefined });
  const state = await app.start();
  assert.equal(state.status, "unsupported");
  assert.equal(state.active, false);
  assert.equal(app.captures, 0);
});

test("unauthorised messages are ignored", () => {
  const app = setup();
  assert.equal(app.receive({ target: "captions", command: "start" }, { id: "other" }), undefined);
  assert.equal(app.receive({ target: "background", command: "start" }, { id: "test" }), undefined);
  assert.equal(app.captures, 0);
});

test("reset position works even if stored geometry is already null", async () => {
  const app = setup("microphone");
  await app.start();
  const overlay = app.Overlay.instances[0];
  overlay.geometry = { x: 20, y: 20, width: 300, height: 200 };
  await app.send("resetPosition");
  assert.equal(overlay.geometry, null);
  assert.equal((await app.send("status")).active, true);
  await app.send("stop");
});

test("Start returns while waiting for media and Stop aborts that wait", async () => {
  let signal;
  const app = setup("media", {
    CaptionMedia: { wait: (nextSignal, notify) => {
      signal = nextSignal;
      notify("waitingMedia");
      return new Promise(() => {});
    } },
  });
  const state = await app.send("start");
  assert.equal(state.active, true);
  await settle();
  assert.equal((await app.send("status")).status, "waitingMedia");
  await app.send("stop");
  assert.equal(signal.aborted, true);
  assert.equal(app.Recognition.instances.length, 0);
});

test("a missing model is offered before waiting for page media", async () => {
  const app = setup();
  app.Recognition.available = async () => "downloadable";
  app.Recognition.install = async () => true;
  const state = await app.start();
  assert.equal(state.status, "modelNeeded");
  assert.equal(app.captures, 0);
});

test("changing the caption language checks its model without a manual restart", async () => {
  const app = setup("microphone");
  app.Recognition.available = async ({ langs }) => langs[0] === "zh-CN" ? "downloadable" : "available";
  app.Recognition.install = async () => true;
  await app.start();
  app.change({ language: "zh-CN" });
  await settle();
  assert.equal(app.Recognition.instances[0].aborted, true);
  assert.equal((await app.send("status")).status, "modelNeeded");
});

test("changing to an installed language resumes recognition automatically", async () => {
  const app = setup("microphone");
  await app.start();
  app.change({ language: "zh-CN" });
  await settle();
  assert.equal(app.Recognition.instances[0].aborted, true);
  assert.equal(app.Recognition.instances[1].lang, "zh-CN");
  assert.equal((await app.send("status")).active, true);
  await app.send("stop");
});
