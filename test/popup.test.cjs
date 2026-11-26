const { test } = require("node:test");
const assert = require("node:assert/strict");
const { load, deferred } = require("./helpers.cjs");

const settle = () => new Promise(setImmediate);

async function setup(active = false, Recognition) {
  const nodes = {};
  for (const selector of ["form", "fieldset", "#source", "#source-hint", "#language", "#language-status", "#language-progress", "#font-size", "#transparency", "output", "#toggle", "#status", "#reset-position", "#reset"]) {
    nodes[selector] = Object.assign(new EventTarget(), { value: "", add() {}, reportValidity: () => true });
  }
  const document = {
    documentElement: {},
    querySelector: (selector) => nodes[selector],
    querySelectorAll: () => [],
  };
  const stored = {};
  const commands = [];
  let save = async (values) => { Object.assign(stored, values); };
  let poll;
  let captionStatus = active ? "listening" : "";
  load(["common.js", "popup.js"], {
    document, Option: class Option {}, Intl,
    SpeechRecognition: Recognition,
    setInterval: (callback) => { poll = callback; },
    browser: {
      storage: { local: { get: async () => stored, set: (values) => save(values) } },
      tabs: { query: async () => [{ id: 42 }] },
      runtime: {
        sendMessage: async (message) => {
          commands.push(message);
          if (message.command === "start") active = true;
          if (message.command === "stop") active = false;
          return { active, status: captionStatus };
        },
      },
    },
  });
  await settle();
  return {
    nodes, commands, stored, poll: () => poll(),
    setSave: (fn) => { save = fn; },
    setStatus: (status) => { captionStatus = status; },
    fire: (selector, event = "click") => nodes[selector].dispatchEvent(new Event(event)),
  };
}

test("Start waits for the selected source to be saved", async () => {
  const app = await setup();
  const pending = deferred();
  app.setSave(async (values) => { await pending.promise; Object.assign(app.stored, values); });
  app.nodes["#source"].value = "microphone";
  app.fire("#source", "change");
  app.fire("#toggle");
  await settle();
  assert.equal(app.commands.filter((message) => message.command === "start").length, 0);
  pending.resolve();
  await settle();
  assert.equal(app.stored.settings.source, "microphone");
  assert.equal(app.commands.at(-1).command, "start");
});

test("selecting a missing language reports availability without starting captions", async () => {
  const checks = [];
  const Recognition = {
    available: async (options) => { checks.push(options); return options.langs[0] === "zh-CN" ? "downloadable" : "available"; },
    install: async () => true,
  };
  const app = await setup(false, Recognition);
  assert.equal(app.nodes["#language-status"].hidden, true);
  app.nodes["#language"].value = "zh-CN";
  app.fire("#language", "change");
  await settle();
  assert.equal(checks.at(-1).langs[0], "zh-CN");
  assert.equal(app.nodes["#language-status"].textContent, "Download this language to start.");
  assert.equal(app.commands.filter((message) => message.command === "start").length, 0);
});

test("an open popup shows indeterminate progress and updates when Firefox reports completion", async () => {
  let installed = false;
  const app = await setup(false, {
    available: async () => installed ? "available" : "downloading",
    install: async () => true,
  });
  assert.equal(app.nodes["#language-progress"].hidden, false);
  installed = true;
  await app.poll();
  await settle();
  assert.equal(app.nodes["#language-progress"].hidden, true);
  assert.equal(app.nodes["#language-status"].hidden, true);
});

test("stale language checks cannot report a missing model for a previous selection", async () => {
  const pending = deferred();
  const app = await setup(false, {
    available: ({ langs }) => langs[0] === "zh-CN" ? pending.promise : Promise.resolve("available"),
    install: async () => true,
  });
  app.nodes["#language"].value = "zh-CN";
  app.fire("#language", "change");
  app.nodes["#language"].value = "en-US";
  app.fire("#language", "change");
  await settle();
  pending.resolve("downloadable");
  await settle();
  assert.equal(app.nodes["#language-status"].hidden, true);
});

test("unsupported languages show an explanation", async () => {
  const app = await setup(false, {
    available: async () => "unavailable",
    install: async () => { throw new Error("Must not install an unsupported language"); },
  });
  assert.equal(app.nodes["#language-status"].hidden, false);
  assert.equal(app.nodes["#language-status"].textContent, "This language is unavailable in Firefox.");
});

test("invalid settings or a failed save do not prevent Stop", async () => {
  const app = await setup(true);
  app.setSave(async () => { throw new Error("Storage unavailable"); });
  app.nodes["#source"].value = "microphone";
  app.fire("#source", "change");
  await settle();
  app.nodes.form.reportValidity = () => false;
  app.fire("#toggle");
  await settle();
  assert.equal(app.commands.at(-1).command, "stop");
});

test("failed saves prevent Start from using a different source", async () => {
  const app = await setup();
  app.setSave(async () => { throw new Error("Storage unavailable"); });
  app.nodes["#source"].value = "microphone";
  app.fire("#source", "change");
  await settle();
  app.fire("#toggle");
  await settle();
  assert.equal(app.commands.filter((message) => message.command === "start").length, 0);
});

test("both reset actions explicitly restore overlay geometry", async () => {
  const app = await setup();
  app.fire("#reset-position");
  await settle();
  assert.equal(app.stored.geometry, null);
  assert.equal(app.commands.at(-1).command, "resetPosition");
  app.nodes.form.reportValidity = () => false;
  app.fire("#reset");
  await settle();
  assert.equal(app.stored.settings.source, "media");
  assert.equal(app.stored.settings.fontSize, 24);
  assert.equal(app.commands.at(-1).command, "resetPosition");
});
