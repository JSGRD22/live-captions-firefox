(() => {
  if (globalThis.LiveCaptions) return;

  const LANGUAGES = Object.freeze([
    ["en-US", "languageEnglishUS"],
    ["en-GB", "languageEnglishGB"],
    ["zh-CN", "languageChineseCN"],
    ["zh-TW", "languageChineseTW"],
    ["es-ES", "languageSpanish"],
    ["fr-FR", "languageFrench"],
    ["de-DE", "languageGerman"],
    ["it-IT", "languageItalian"],
    ["ja-JP", "languageJapanese"],
    ["ko-KR", "languageKorean"],
    ["pt-BR", "languagePortuguese"],
    ["hi-IN", "languageHindi"],
    ["ar-SA", "languageArabic"],
  ]);
  const DEFAULTS = Object.freeze({
    source: "media",
    language: "en-US",
    fontSize: 24,
    transparency: 20,
  });
  const clamp = (value, min, max) => Math.min(max, Math.max(min, value));
  const integer = (value, fallback, min, max) =>
    Number.isFinite(value) ? clamp(Math.round(value), min, max) : fallback;

  function settings(value = {}) {
    value = value || {};
    return {
      source: value.source === "microphone" ? "microphone" : "media",
      language: LANGUAGES.some(([code]) => code === value.language)
        ? value.language : DEFAULTS.language,
      fontSize: integer(value.fontSize, DEFAULTS.fontSize, 12, 64),
      transparency: integer(value.transparency, DEFAULTS.transparency, 0, 100),
    };
  }

  function viewportBounds(viewport) {
    const width = Math.max(1, viewport.width);
    const height = Math.max(1, viewport.height);
    const margin = Math.min(12, width / 4, height / 4);
    const maxWidth = width - margin * 2;
    const maxHeight = height - margin * 2;
    return { width, height, margin, maxWidth, maxHeight,
      minWidth: Math.min(240, maxWidth), minHeight: Math.min(100, maxHeight) };
  }

  function geometry(value, viewport) {
    const { width, height, margin, maxWidth, maxHeight, minWidth, minHeight } = viewportBounds(viewport);
    const valid = value && ["x", "y", "width", "height"].every(
      (key) => Number.isFinite(value[key]),
    );
    const w = clamp(valid ? value.width : 640, minWidth, maxWidth);
    const h = clamp(valid ? value.height : 152, minHeight, maxHeight);
    return {
      x: clamp(valid ? value.x : (width - w) / 2, margin, width - w - margin),
      y: clamp(valid ? value.y : height - h - 32, margin, height - h - margin),
      width: w,
      height: h,
    };
  }

  function resizeGeometry(value, edge, dx, dy, viewport) {
    const initial = geometry(value, viewport);
    const bounds = viewportBounds(viewport);
    const { margin, minWidth, minHeight } = bounds;
    let { x, y, width, height } = initial;
    if (edge.includes("w")) {
      x = clamp(initial.x + dx, margin, initial.x + initial.width - minWidth);
      width = initial.x + initial.width - x;
    } else if (edge.includes("e")) {
      width = clamp(initial.width + dx, minWidth, bounds.width - x - margin);
    }
    if (edge.includes("n")) {
      y = clamp(initial.y + dy, margin, initial.y + initial.height - minHeight);
      height = initial.y + initial.height - y;
    } else if (edge.includes("s")) {
      height = clamp(initial.height + dy, minHeight, bounds.height - y - margin);
    }
    return { x, y, width, height };
  }

  const t = (key, substitutions) => browser.i18n.getMessage(key, substitutions) || key;

  function localize(root = document) {
    root.querySelectorAll("[data-i18n]").forEach((element) => {
      element.textContent = t(element.dataset.i18n);
    });
    root.querySelectorAll("[data-i18n-label]").forEach((element) => {
      element.setAttribute("aria-label", t(element.dataset.i18nLabel));
    });
  }

  globalThis.LiveCaptions = Object.freeze({
    DEFAULTS, LANGUAGES, clamp, settings, geometry, resizeGeometry, t, localize,
  });
})();
