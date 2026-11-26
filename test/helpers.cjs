const { readFileSync } = require("node:fs");
const path = require("node:path");
const vm = require("node:vm");

const root = path.resolve(__dirname, "..");
const english = JSON.parse(readFileSync(path.join(root, "extension/_locales/en/messages.json"), "utf8"));

function load(files, globals = {}) {
  const browser = {
    i18n: {
      getMessage(key) {
        if (key === "@@bidi_dir") return "ltr";
        if (!english[key]) throw new Error(`Missing translation: ${key}`);
        return english[key].message;
      },
      getUILanguage: () => "en-US",
    },
    ...globals.browser,
  };
  const context = vm.createContext({
    console, setTimeout, clearTimeout, AbortController, Event, EventTarget,
    ...globals, browser,
  });
  for (const file of files) {
    vm.runInContext(readFileSync(path.join(root, "extension", file), "utf8"), context, { filename: file });
  }
  return context;
}

function clock() {
  const jobs = new Map();
  let id = 0;
  return {
    jobs,
    setTimeout(callback, delay) {
      const key = ++id;
      jobs.set(key, { callback, delay });
      return key;
    },
    clearTimeout(key) { jobs.delete(key); },
    next() {
      const [key, job] = jobs.entries().next().value;
      jobs.delete(key);
      job.callback();
      return job.delay;
    },
  };
}

function recognition() {
  return class Recognition {
    static instances = [];
    constructor() {
      this.processLocally = false;
      this.constructor.instances.push(this);
    }
    start(...args) {
      this.args = args;
      this.onstart?.();
    }
    abort() { this.aborted = true; }
  };
}

function deferred() {
  let resolve;
  let reject;
  const promise = new Promise((yes, no) => { resolve = yes; reject = no; });
  return { promise, resolve, reject };
}

module.exports = { load, clock, recognition, deferred, root };
