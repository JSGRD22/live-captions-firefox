const { test } = require("node:test");
const assert = require("node:assert/strict");
const { load } = require("./helpers.cjs");

let nextId = 0;
class Track extends EventTarget {
  constructor(kind = "audio") {
    super();
    this.kind = kind;
    this.id = String(nextId++);
    this.readyState = "live";
  }
  clone() { return new Track(this.kind); }
  stop() { this.readyState = "ended"; }
}

class Stream extends EventTarget {
  constructor(tracks = []) { super(); this.tracks = tracks; }
  getTracks() { return this.tracks; }
  getAudioTracks() { return this.tracks.filter((track) => track.kind === "audio"); }
}

class AudioContext {
  static instances = [];
  constructor() {
    this.sources = [];
    this.constructor.instances.push(this);
  }
  createMediaStreamDestination() {
    return this.output = { stream: new Stream([new Track()]) };
  }
  createMediaStreamSource(stream) {
    const source = { stream, connect: (destination) => { source.connected = destination; } };
    this.sources.push(source);
    return source;
  }
  async resume() { this.resumed = true; }
  async close() { this.closed = true; }
}

function media(overrides = {}) {
  return {
    localName: "audio", paused: false, ended: false, readyState: 4,
    matches: (selector) => selector === "audio, video",
    ...overrides,
  };
}
const root = (...elements) => ({ querySelectorAll: () => elements });
function capture(document, extras = {}) {
  return load(["media.js"], { document, MediaStream: Stream, AudioContext, ...extras }).CaptionMedia.capture();
}

test("no playing media returns a useful error without invoking capture", async () => {
  let calls = 0;
  const document = root(media({ paused: true, captureStream() { calls++; } }));
  await assert.rejects(capture(document), { message: "noMedia" });
  assert.equal(calls, 0);
});

test("cleanup stops capture tracks but never changes page playback", async () => {
  const audio = new Track();
  const video = new Track("video");
  const element = media({ captureStream: () => new Stream([audio, video]) });
  const result = await capture(root(element));
  assert.equal(result.track, audio);
  result.release();
  assert.equal(audio.readyState, "ended");
  assert.equal(video.readyState, "ended");
  assert.equal(element.paused, false);
});

test("call-stream capture clones tracks and preserves the call on stop", async () => {
  const original = new Track();
  const result = await capture(root(media({ srcObject: new Stream([original]) })));
  assert.notEqual(result.track, original);
  result.release();
  assert.equal(result.track.readyState, "ended");
  assert.equal(original.readyState, "live");
});

test("protected players do not hide another capturable player", async () => {
  const audio = new Track();
  const result = await capture(root(
    media({ captureStream() { throw new Error("DRM"); } }),
    media({ mozCaptureStream: () => new Stream([audio]) }),
  ));
  assert.equal(result.track, audio);
  result.release();
  await assert.rejects(capture(root(media())), { message: "noMediaAudio" });
});

test("multiple tracks mix into a stream rather than a speaker destination", async () => {
  const a = new Track();
  const b = new Track();
  const result = await capture(root(
    media({ srcObject: new Stream([a]) }),
    media({ srcObject: new Stream([b]) }),
  ));
  const context = AudioContext.instances.at(-1);
  assert.equal(context.sources.length, 2);
  assert.ok(context.sources.every((source) => source.connected === context.output));
  assert.equal(context.resumed, true);
  assert.notEqual(result.track, a);
  result.release();
  assert.equal(context.closed, true);
  assert.equal(a.readyState, "live");
  assert.equal(b.readyState, "live");
});

test("the same call track shown in two elements is only captured once", async () => {
  const original = new Track();
  const stream = new Stream([original]);
  const result = await capture(root(media({ srcObject: stream }), media({ srcObject: stream })));
  assert.equal(result.inputs.length, 1);
  result.release();
});

test("open shadow roots and accessible frames are searched", async () => {
  const audio = new Track();
  const document = root({
    matches: () => false,
    shadowRoot: root({
      localName: "iframe", matches: () => false,
      contentDocument: root(media({ captureStream: () => new Stream([audio]) })),
    }),
  }, {
    localName: "iframe", matches: () => false,
    get contentDocument() { throw new Error("Cross-origin"); },
  });
  const result = await capture(document);
  assert.equal(result.track, audio);
  result.release();
});

test("a blocked mixer times out and releases its captured clones", async () => {
  const { clock } = require("./helpers.cjs");
  const timers = clock();
  class BlockedContext extends AudioContext {
    resume() { return new Promise(() => {}); }
  }
  const pending = capture(root(
    media({ srcObject: new Stream([new Track()]) }),
    media({ srcObject: new Stream([new Track()]) }),
  ), { AudioContext: BlockedContext, ...timers });
  await new Promise(setImmediate);
  assert.equal(timers.next(), 3000);
  await assert.rejects(pending, { message: "autoplayBlocked" });
  const context = AudioContext.instances.at(-1);
  assert.equal(context.closed, true);
  assert.ok(context.sources.every((source) => source.stream.getAudioTracks()[0].readyState === "ended"));
});

test("tracks added after captureStream returns are captured and released", async () => {
  const stream = new Stream();
  const pending = capture(root(media({ captureStream: () => stream })));
  const track = new Track();
  stream.tracks.push(track);
  stream.dispatchEvent(new Event("addtrack"));
  const result = await pending;
  assert.equal(result.track, track);
  result.release();
  assert.equal(track.readyState, "ended");
});

test("permanently muted capture tracks produce an error rather than silent capture", async () => {
  const { clock } = require("./helpers.cjs");
  const timers = clock();
  const track = new Track();
  track.muted = true;
  const pending = capture(root(media({ captureStream: () => new Stream([track]) })), timers);
  assert.equal(timers.next(), 750);
  await assert.rejects(pending, { message: "noMediaAudio" });
  assert.equal(track.readyState, "ended");
});

test("waiting discovers playback started after captions were enabled", async () => {
  const { clock } = require("./helpers.cjs");
  const timers = clock();
  const track = new Track();
  const element = media({ paused: true, captureStream: () => new Stream([track]) });
  const controller = new AbortController();
  const statuses = [];
  const { CaptionMedia } = load(["media.js"], {
    document: root(element), MediaStream: Stream, AudioContext, ...timers,
  });
  const pending = CaptionMedia.wait(controller.signal, (status) => statuses.push(status));
  await new Promise(setImmediate);
  assert.equal(statuses.at(-1), "waitingMedia");
  element.paused = false;
  assert.equal(timers.next(), 500);
  const result = await pending;
  assert.equal(result.track, track);
  assert.equal(timers.jobs.size, 0);
  result.release();
});

test("Stop cancels waiting and removes its timer", async () => {
  const { clock } = require("./helpers.cjs");
  const timers = clock();
  const controller = new AbortController();
  const { CaptionMedia } = load(["media.js"], {
    document: root(), MediaStream: Stream, AudioContext, ...timers,
  });
  const pending = CaptionMedia.wait(controller.signal, () => {});
  const rejected = assert.rejects(pending, { message: "cancelled" });
  await new Promise(setImmediate);
  assert.equal(timers.jobs.size, 1);
  controller.abort();
  await rejected;
  assert.equal(timers.jobs.size, 0);
});

