(() => {
  const { DEFAULTS, LANGUAGES, settings, t, localize } = LiveCaptions;
  const form = document.querySelector("form");
  const controls = document.querySelector("fieldset");
  const source = document.querySelector("#source");
  const sourceHint = document.querySelector("#source-hint");
  const language = document.querySelector("#language");
  const languageStatus = document.querySelector("#language-status");
  const languageProgress = document.querySelector("#language-progress");
  const Recognition = globalThis.SpeechRecognition || globalThis.webkitSpeechRecognition;
  const fontSize = document.querySelector("#font-size");
  const transparency = document.querySelector("#transparency");
  const value = document.querySelector("output");
  const toggle = document.querySelector("#toggle");
  const status = document.querySelector("#status");
  let tabId;
  let active = false;
  let lastStatus = "";
  let busy = true;
  let pending = Promise.resolve();
  let languageCheck = 0;

  async function checkLanguage() {
    const token = ++languageCheck;
    languageStatus.hidden = true;
    languageProgress.hidden = true;
    if (typeof Recognition?.available !== "function") return;
    try {
      const availability = await Recognition.available({ langs: [language.value], processLocally: true });
      if (token !== languageCheck) return;
      const needsModel = ["downloadable", "downloading"].includes(availability);
      languageProgress.hidden = availability !== "downloading";
      languageStatus.hidden = !needsModel && availability !== "unavailable";
      languageStatus.textContent = t(availability === "downloading" ? "downloading"
        : needsModel ? "modelNeeded" : "languageUnavailable");
    } catch {
      if (token !== languageCheck) return;
      languageStatus.hidden = false;
      languageStatus.textContent = t("languageCheckFailed");
    }
  }

  document.documentElement.lang = browser.i18n.getUILanguage();
  document.documentElement.dir = browser.i18n.getMessage("@@bidi_dir") || "ltr";
  localize();
  for (const [code, key] of LANGUAGES) {
    language.add(new Option(t(key), code));
  }

  const percent = new Intl.NumberFormat(browser.i18n.getUILanguage(), { style: "percent" });
  function updatePercent() {
    value.value = percent.format(Number(transparency.value) / 100);
  }

  function renderSettings(saved) {
    source.value = saved.source;
    sourceHint.hidden = saved.source !== "microphone";
    language.value = saved.language;
    fontSize.value = saved.fontSize;
    transparency.value = saved.transparency;
    updatePercent();
  }

  function renderState(state) {
    active = !!state.active;
    lastStatus = state.status;
    toggle.textContent = t(active ? "stop" : "start");
    status.textContent = state.status ? t(state.status) : "";
  }

  function command(command) {
    return browser.runtime.sendMessage({ target: "background", tabId, command });
  }

  function save() {
    if (!form.reportValidity()) return;
    const saved = settings({
      source: source.value,
      language: language.value,
      fontSize: Number(fontSize.value),
      transparency: Number(transparency.value),
    });
    pending = pending.catch(() => {}).then(() => browser.storage.local.set({ settings: saved }));
    pending.catch(() => { status.textContent = t("storageError"); });
  }

  async function action(task, requireSave = true) {
    if (busy) return;
    busy = true;
    controls.disabled = true;
    try {
      if (requireSave) await pending;
      else await pending.catch(() => {});
      await task();
    } catch {
      status.textContent = t("actionFailed");
    } finally {
      busy = false;
      controls.disabled = false;
    }
  }

  form.addEventListener("submit", (event) => event.preventDefault());
  source.addEventListener("change", () => {
    sourceHint.hidden = source.value !== "microphone";
    save();
  });
  language.addEventListener("change", () => { save(); void checkLanguage(); });
  fontSize.addEventListener("change", save);
  transparency.addEventListener("input", () => { updatePercent(); save(); });
  toggle.addEventListener("click", () => {
    if (!active && !form.reportValidity()) return;
    void action(async () => {
      status.textContent = t(active ? "stopping" : "starting");
      renderState(await command(active ? "stop" : "start"));
    }, !active);
  });
  document.querySelector("#reset-position").addEventListener("click", () => {
    void action(async () => {
      await browser.storage.local.set({ geometry: null });
      await command("resetPosition");
      status.textContent = t("positionReset");
    }, false);
  });
  document.querySelector("#reset").addEventListener("click", () => {
    void action(async () => {
      await browser.storage.local.set({ settings: DEFAULTS, geometry: null });
      await command("resetPosition");
      renderSettings(DEFAULTS);
      void checkLanguage();
      status.textContent = t("defaultsReset");
    }, false);
  });

  async function init() {
    try {
      const [saved, tabs] = await Promise.all([
        browser.storage.local.get("settings"),
        browser.tabs.query({ active: true, currentWindow: true }),
      ]);
      tabId = tabs[0]?.id;
      renderSettings(settings(saved.settings));
      void checkLanguage();
      renderState(await command("status"));
      busy = false;
      controls.disabled = false;
      setInterval(async () => {
        if (busy) return;
        if (!languageProgress.hidden) void checkLanguage();
        try {
          const state = await command("status");
          if (!busy && (active !== !!state.active || lastStatus !== state.status)) renderState(state);
        } catch { /* The tab may have closed. */ }
      }, 1000);
    } catch {
      status.textContent = t("actionFailed");
    }
  }
  void init();
})();
