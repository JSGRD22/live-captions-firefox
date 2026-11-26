const { test } = require("node:test");
const assert = require("node:assert/strict");
const { load } = require("./helpers.cjs");

class Element extends EventTarget {
  constructor(name) {
    super();
    this.localName = name;
    this.children = [];
    this.style = { setProperty(key, value) { this[key] = value; } };
  }
  append(...children) {
    for (const child of children) {
      child.parentElement = this;
      this.children.push(child);
    }
  }
  setAttribute(key, value) { this[key] = value; }
  attachShadow() { return new Element("shadow-root"); }
  setPointerCapture(id) { this.capture = id; }
  focus() { this.focused = true; }
  remove() { this.removed = true; }
  closest(selector) {
    return this.localName === selector ? this : this.parentElement?.closest(selector);
  }
}

function fire(element, type, properties = {}) {
  const event = new Event(type, { cancelable: true });
  for (const [key, value] of Object.entries(properties)) {
    Object.defineProperty(event, key, { value });
  }
  element.dispatchEvent(event);
  return event;
}

function setup() {
  const document = Object.assign(new EventTarget(), {
    documentElement: new Element("html"),
    createElement: (name) => new Element(name),
  });
  const window = Object.assign(new EventTarget(), { innerWidth: 1200, innerHeight: 800 });
  const { CaptionOverlay, LiveCaptions } = load(["common.js", "overlay.js"], { document, window });
  const saved = [];
  let closed = false;
  const overlay = new CaptionOverlay(null, () => { closed = true; }, (value) => saved.push(value), () => {});
  overlay.panel.getBoundingClientRect = () => ({
    left: overlay.saved.x, right: overlay.saved.x + overlay.saved.width,
    top: overlay.saved.y, bottom: overlay.saved.y + overlay.saved.height,
  });
  const pointer = (x, y, extras = {}) => ({
    clientX: x, clientY: y, button: 0, isPrimary: true, pointerId: 1, ...extras,
  });
  return { overlay, saved, pointer, LiveCaptions, get closed() { return closed; } };
}

test("dragging the caption body moves the window and saves on release", () => {
  const { overlay, pointer, saved } = setup();
  const initial = { ...overlay.saved };
  const x = initial.x + 100;
  const y = initial.y + 50;
  fire(overlay.panel, "pointerdown", pointer(x, y));
  fire(overlay.panel, "pointermove", pointer(x + 30, y - 20));
  assert.equal(overlay.saved.x, initial.x + 30);
  assert.equal(overlay.saved.y, initial.y - 20);
  assert.equal(overlay.saved.width, initial.width);
  assert.equal(saved.length, 0);
  fire(overlay.panel, "lostpointercapture");
  assert.equal(saved.length, 1);
  overlay.destroy();
});

test("dragging the left edge resizes while anchoring the right edge", () => {
  const { overlay, pointer } = setup();
  const initial = { ...overlay.saved };
  fire(overlay.panel, "pointerdown", pointer(initial.x + 1, initial.y + 50));
  fire(overlay.panel, "pointermove", pointer(initial.x - 29, initial.y + 50));
  assert.equal(overlay.saved.x, initial.x - 30);
  assert.equal(overlay.saved.width, initial.width + 30);
  assert.equal(overlay.saved.x + overlay.saved.width, initial.x + initial.width);
  overlay.destroy();
});

test("corner resizing respects minimum dimensions and the viewport", () => {
  const { LiveCaptions, overlay } = setup();
  const viewport = { width: 1200, height: 800 };
  for (const edge of ["n", "s", "e", "w", "ne", "nw", "se", "sw"]) {
    for (const delta of [-5000, 5000]) {
      const g = LiveCaptions.resizeGeometry(overlay.saved, edge, delta, delta, viewport);
      assert.ok(g.width >= 240 && g.height >= 100);
      assert.ok(g.x >= 12 && g.y >= 12);
      assert.ok(g.x + g.width <= 1188);
      assert.ok(g.y + g.height <= 788);
    }
  }
  overlay.destroy();
});

test("buttons remain clickable without initiating a window drag", () => {
  const app = setup();
  const { overlay, pointer } = app;
  const close = overlay.panel.children.find((child) => child.className === "close");
  const initial = { ...overlay.saved };
  fire(overlay.panel, "pointerdown", pointer(initial.x + 100, initial.y + 50, { target: close }));
  fire(overlay.panel, "pointermove", pointer(initial.x + 200, initial.y + 50));
  assert.equal(overlay.saved.x, initial.x);
  fire(close, "click");
  assert.equal(app.closed, true);
  overlay.destroy();
});

test("keyboard movement and Alt resizing work without visible handles", () => {
  const { overlay } = setup();
  const initial = { ...overlay.saved };
  fire(overlay.panel, "keydown", { key: "ArrowLeft" });
  assert.equal(overlay.saved.x, initial.x - 10);
  fire(overlay.panel, "keydown", { key: "ArrowLeft", altKey: true });
  assert.equal(overlay.saved.width, initial.width - 10);
  assert.equal(overlay.saved.x, initial.x - 10);
  assert.equal(overlay.panel.children.some((child) => child.localName === "header"), false);
  overlay.destroy();
});
