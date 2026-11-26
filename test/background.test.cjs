const { test } = require("node:test");
const assert = require("node:assert/strict");
const { load } = require("./helpers.cjs");

function setup({ restricted = false, injected = true } = {}) {
  let receive;
  const injections = [];
  const sends = [];
  load(["common.js", "background.js"], {
    browser: {
      runtime: { id: "test", onMessage: { addListener: (listener) => { receive = listener; } } },
      scripting: {
        executeScript: async (options) => {
          injections.push(options);
          if (restricted) throw new Error("Restricted page");
        },
      },
      tabs: {
        sendMessage: async (id, message) => {
          sends.push({ id, message });
          if (!injected) throw new Error("No content script");
          return { active: message.command === "start", status: "" };
        },
      },
    },
  });
  return {
    injections, sends,
    command: (command, tabId = 42) => receive({ target: "background", command, tabId }, { id: "test" }),
    receive,
  };
}

test("only Start injects content scripts into the selected tab", async () => {
  const app = setup();
  await app.command("status");
  await app.command("resetPosition");
  assert.equal(app.injections.length, 0);
  await app.command("start");
  assert.equal(app.injections.length, 1);
  assert.equal(app.injections[0].target.tabId, 42);
  assert.equal(app.injections[0].files.at(-1), "content.js");
  assert.equal(app.sends.at(-1).id, 42);
  assert.equal(app.sends.at(-1).message.command, "start");
});

test("restricted pages return a short error without attempting recognition", async () => {
  const app = setup({ restricted: true });
  const state = await app.command("start");
  assert.equal(state.status, "pageUnavailable");
  assert.equal(state.active, false);
  assert.equal(app.sends.length, 0);
});

test("opening the popup on a new page reports idle without injection", async () => {
  const app = setup({ injected: false });
  const state = await app.command("status");
  assert.equal(state.active, false);
  assert.equal(state.status, "");
  assert.equal(app.injections.length, 0);
});

test("the background ignores unrelated or untrusted messages", () => {
  const app = setup();
  assert.equal(app.receive({ target: "captions", command: "start" }, { id: "test" }), undefined);
  assert.equal(app.receive({ target: "background", command: "start" }, { id: "other" }), undefined);
  assert.equal(app.injections.length, 0);
});

