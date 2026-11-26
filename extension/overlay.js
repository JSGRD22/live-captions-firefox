(() => {
  if (globalThis.CaptionOverlay) return;
  const { geometry, resizeGeometry, t } = LiveCaptions;

  class CaptionOverlay {
    constructor(savedGeometry, onClose, onSave, onInstall) {
      this.saved = savedGeometry;
      this.onSave = onSave;
      this.events = new AbortController();
      const host = this.host = document.createElement("div");
      host.style.cssText = "all:initial!important;position:fixed!important;z-index:2147483647!important;display:block!important;margin:0!important;padding:0!important;border:0!important;transform:none!important;opacity:1!important;visibility:visible!important;";
      const shadow = host.attachShadow({ mode: "closed" });
      const style = document.createElement("style");
      style.textContent = `
        :host { color-scheme: dark; }
        * { box-sizing: border-box; }
        section {
          width: 100%; height: 100%; display: flex; flex-direction: column;
          position: relative; overflow: hidden; color: #fff;
          cursor: move; touch-action: none; user-select: none;
          background: rgba(0, 0, 0, var(--caption-opacity, .8));
          font: var(--caption-size, 24px)/1.4 sans-serif; text-align: start;
        }
        button {
          font: 12px/1.4 sans-serif; color: #fff; background: transparent;
          border: 0; padding: 4px 8px; cursor: pointer;
        }
        :focus-visible { outline: 2px solid #fff; outline-offset: -2px; }
        .close { position: absolute; top: 8px; right: 8px; min-height: 28px; }
        .install { border: 1px solid #aaa; margin-top: 8px; }
        .text { flex: 1; min-height: 0; overflow: auto; padding: 12px 60px 12px 16px;
          overflow-wrap: anywhere; white-space: pre-wrap; }
        .status { font: 14px/1.4 sans-serif; margin: 0; }
        .transcript { margin: 0; }
        progress { display: block; width: 100%; margin-top: 8px; }
        [hidden] { display: none; }
      `;
      shadow.append(style);
      const panel = this.panel = document.createElement("section");
      panel.setAttribute("role", "region");
      panel.setAttribute("aria-label", t("captions"));
      panel.setAttribute("aria-description", t("overlayControls"));
      panel.tabIndex = 0;
      panel.lang = browser.i18n.getUILanguage();
      panel.dir = browser.i18n.getMessage("@@bidi_dir") || "ltr";
      const text = document.createElement("div");
      text.className = "text";
      this.status = document.createElement("p");
      this.status.className = "status";
      this.status.setAttribute("role", "status");
      this.transcript = document.createElement("p");
      this.transcript.className = "transcript";
      this.transcript.dir = "auto";
      this.transcript.setAttribute("aria-live", "polite");
      this.transcript.setAttribute("aria-atomic", "true");
      text.append(this.status, this.transcript);
      this.progress = document.createElement("progress");
      this.progress.setAttribute("aria-label", t("downloading"));
      this.progress.hidden = true;
      text.append(this.progress);
      const install = this.install = this.button("downloadLanguage", text, "install");
      install.hidden = true;
      install.addEventListener("click", onInstall);
      panel.append(text);
      this.button("close", panel, "close").addEventListener("click", onClose);
      shadow.append(panel);
      this.attach();
      this.place(savedGeometry);
      this.manipulate();
      window.addEventListener("resize", () => this.place(this.saved), { signal: this.events.signal });
      document.addEventListener("fullscreenchange", () => {
        this.attach();
        this.place(this.saved);
      }, { signal: this.events.signal });
    }

    button(key, parent, className = "") {
      const button = document.createElement("button");
      button.type = "button";
      button.textContent = t(key);
      button.className = className;
      parent.append(button);
      return button;
    }

    attach() {
      (document.fullscreenElement || document.documentElement).append(this.host);
    }

    place(value) {
      this.saved = geometry(value, { width: window.innerWidth, height: window.innerHeight });
      for (const [key, value] of Object.entries(this.saved)) {
        const property = { x: "left", y: "top" }[key] || key;
        this.host.style.setProperty(property, `${value}px`, "important");
      }
    }

    manipulate() {
      const handle = this.panel;
      let drag = null;
      const edgeAt = (event) => {
        const bounds = handle.getBoundingClientRect();
        const threshold = event.pointerType === "touch" ? 12 : 8;
        const vertical = event.clientY - bounds.top < threshold ? "n"
          : bounds.bottom - event.clientY < threshold ? "s" : "";
        const horizontal = event.clientX - bounds.left < threshold ? "w"
          : bounds.right - event.clientX < threshold ? "e" : "";
        return vertical + horizontal;
      };
      const change = (initial, edge, dx, dy) => {
        this.place(edge
          ? resizeGeometry(initial, edge, dx, dy, { width: window.innerWidth, height: window.innerHeight })
          : { ...initial, x: initial.x + dx, y: initial.y + dy });
      };
      handle.addEventListener("pointerdown", (event) => {
        if (event.button !== 0 || !event.isPrimary || event.target.closest("button")) return;
        drag = { x: event.clientX, y: event.clientY, edge: edgeAt(event), initial: { ...this.saved } };
        handle.setPointerCapture(event.pointerId);
        event.preventDefault();
        event.stopPropagation();
        handle.focus();
      });
      handle.addEventListener("pointermove", (event) => {
        if (drag) change(drag.initial, drag.edge, event.clientX - drag.x, event.clientY - drag.y);
        else {
          const cursors = { n: "ns-resize", s: "ns-resize", w: "ew-resize", e: "ew-resize",
            nw: "nwse-resize", se: "nwse-resize", ne: "nesw-resize", sw: "nesw-resize" };
          handle.style.cursor = cursors[edgeAt(event)] || "move";
        }
      });
      handle.addEventListener("lostpointercapture", () => {
        if (!drag) return;
        drag = null;
        this.onSave(this.saved);
      });
      handle.addEventListener("keydown", (event) => {
        if (event.target !== handle) return;
        const directions = { ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, -1], ArrowDown: [0, 1] };
        const delta = directions[event.key];
        if (!delta) return;
        event.preventDefault();
        event.stopPropagation();
        const step = event.shiftKey ? 40 : 10;
        change(this.saved, event.altKey ? "se" : "", delta[0] * step, delta[1] * step);
        this.onSave(this.saved);
      });
    }

    apply(settings) {
      this.panel.style.setProperty("--caption-size", `${settings.fontSize}px`);
      this.panel.style.setProperty("--caption-opacity", String(1 - settings.transparency / 100));
    }

    setStatus(key) {
      this.status.textContent = key ? t(key) : "";
      this.status.hidden = !key;
      this.install.hidden = !["modelNeeded", "downloadFailed"].includes(key);
      this.progress.hidden = key !== "downloading";
    }

    setText(text) {
      this.transcript.textContent = text;
      this.transcript.parentElement.scrollTop = this.transcript.parentElement.scrollHeight;
      this.status.hidden = !!text;
    }

    destroy() {
      this.events.abort();
      this.host.remove();
    }
  }

  globalThis.CaptionOverlay = CaptionOverlay;
})();
