(() => {
  if (globalThis.liveCaptionController) return;
  const { settings } = LiveCaptions;
  const Recognition = globalThis.SpeechRecognition || globalThis.webkitSpeechRecognition;
  const fatal = new Set([
    "audioEnded", "permissionDenied", "captureFailed", "networkError",
    "languageUnavailable", "recognitionError", "modelNeeded",
  ]);
  let current = settings();
  let overlay = null;
  let captured = null;
  let events = null;
  let active = false;
  let status = "";
  let generation = 0;
  const installations = new Map();

  const recognizer = new CaptionRecognizer(Recognition, (key) => {
    if (fatal.has(key)) halt();
    setStatus(key);
  }, (text) => overlay?.setText(text));

  const state = () => ({ active, status });
  function setStatus(key) {
    status = key;
    overlay?.setStatus(key);
  }

  function halt() {
    generation++;
    active = false;
    recognizer.stop();
    events?.abort();
    events = null;
    captured?.release();
    captured = null;
  }

  function stop() {
    halt();
    overlay?.destroy();
    overlay = null;
    status = "";
    return state();
  }

  function fail(key) {
    halt();
    setStatus(key);
    return state();
  }

  async function start() {
    halt();
    const token = generation;
    active = true;
    setStatus("starting");
    try {
      const saved = await browser.storage.local.get(["settings", "geometry"]);
      if (token !== generation) return state();
      current = settings(saved.settings);
      showOverlay(saved);
      setStatus("starting");
      if (!Recognition) return fail("unsupported");
      events = new AbortController();
      // Return to the popup immediately; waiting for playback must remain stoppable.
      void begin(token);
    } catch {
      if (token === generation) fail("captureFailed");
    }
    return state();
  }

  async function begin(token) {
    try {
      if (typeof Recognition.available === "function") {
        const availability = await Recognition.available({ langs: [current.language], processLocally: true });
        if (token !== generation) return state();
        if (availability === "unavailable") return fail("languageUnavailable");
        if (availability === "downloadable" || availability === "downloading") {
          return fail(installations.has(current.language) ? "downloading" : "modelNeeded");
        }
      }

      if (current.source === "media") {
        const result = await CaptionMedia.wait(events.signal, (key) => {
          if (token === generation) setStatus(key);
        });
        if (token !== generation) {
          result.release();
          return;
        }
        captured = result;
      }

      if (captured) {
        const inputs = captured.inputs;
        if (inputs.every((track) => track.readyState !== "live")) return fail("audioEnded");
        for (const input of inputs) {
          input.addEventListener("ended", () => {
            if (inputs.every((track) => track.readyState !== "live")) fail("audioEnded");
          }, { signal: events.signal });
        }
      }
      recognizer.start(captured?.track || null, current.language);
    } catch (error) {
      if (token !== generation) return state();
      const known = new Set(["noMedia", "noMediaAudio", "autoplayBlocked"]);
      fail(known.has(error.message) ? error.message
        : error.name === "NotAllowedError" ? "permissionDenied"
        : error.name === "NotSupportedError" ? "languageUnavailable" : "captureFailed");
    }
  }

  function showOverlay(saved) {
    if (!overlay) {
      overlay = new CaptionOverlay(saved.geometry, stop, (geometry) => {
        void browser.storage.local.set({ geometry }).catch(() => setStatus("storageError"));
      }, installLanguage);
    }
    overlay.apply(current);
    overlay.setText("");
  }

  async function installLanguage() {
    if (!["modelNeeded", "downloadFailed"].includes(status) || typeof Recognition?.install !== "function") return;
    const language = current.language;
    if (installations.has(language)) return;
    const job = {};
    installations.set(language, job);
    setStatus("downloading");
    try {
      // The webpage owns this request, independently of the popup and overlay lifetimes.
      job.promise = Recognition.install({ langs: [language], processLocally: true });
      const installed = await job.promise;
      if (current.language !== language || !overlay || status !== "downloading") return;
      if (!installed) setStatus("downloadFailed");
      else await start();
    } catch {
      if (current.language === language && overlay && status === "downloading") setStatus("downloadFailed");
    } finally {
      if (installations.get(language) === job) installations.delete(language);
    }
  }

  browser.runtime.onMessage.addListener((message, sender) => {
    if (sender.id !== browser.runtime.id || message?.target !== "captions") return;
    if (message.command === "status") return Promise.resolve(state());
    if (message.command === "start") return start();
    if (message.command === "stop") return Promise.resolve(stop());
    if (message.command === "resetPosition") {
      overlay?.place(null);
      return Promise.resolve(state());
    }
  });

  browser.storage.onChanged.addListener((changes, area) => {
    if (area !== "local") return;
    if (changes.geometry) overlay?.place(changes.geometry.newValue);
    if (!changes.settings) return;
    const next = settings(changes.settings.newValue);
    const sourceChanged = next.source !== current.source;
    const languageChanged = next.language !== current.language;
    const wasActive = active;
    current = next;
    overlay?.apply(current);
    if (languageChanged && !sourceChanged && wasActive) {
      void start();
    } else if ((sourceChanged || languageChanged) && (active || overlay)) {
      halt();
      setStatus("settingsChanged");
    }
  });
  window.addEventListener("pagehide", stop);
  globalThis.liveCaptionController = Object.freeze({ stop });
})();
