(() => {
  if (globalThis.CaptionRecognizer) return;

  // Each run owns its callbacks and timer. An old run cannot restart after stop().
  class CaptionRecognizer {
    constructor(Recognition, onStatus, onText) {
      this.Recognition = Recognition;
      this.onStatus = onStatus;
      this.onText = onText;
      this.run = null;
    }

    start(track, language) {
      this.stop();
      const run = { track, language, recognition: null, timer: null, delay: 500, final: "" };
      this.run = run;
      this.listen(run);
    }

    listen(run) {
      if (this.run !== run) return;
      if (run.track && run.track.readyState !== "live") {
        this.fail("audioEnded");
        return;
      }
      try {
        const recognition = new this.Recognition();
        const previous = run.final;
        run.recognition = recognition;
        recognition.lang = run.language;
        recognition.continuous = true;
        recognition.interimResults = true;
        if ("processLocally" in recognition) recognition.processLocally = true;
        recognition.onstart = () => {
          if (this.run === run) this.onStatus("listening");
        };
        recognition.onresult = (event) => {
          if (this.run !== run) return;
          const final = [];
          const interim = [];
          for (let i = 0; i < event.results.length; i++) {
            const text = (event.results[i][0]?.transcript || "").trim();
            if (event.results[i].isFinal) {
              final.push(text);
            } else {
              interim.push(text);
            }
          }
          run.final = [previous, ...final].filter(Boolean).join(" ").slice(-600);
          run.delay = 500;
          this.onText([run.final, ...interim].filter(Boolean).join(" ").slice(-600));
        };
        recognition.onerror = (event) => {
          if (this.run !== run) return;
          if (event.error === "no-speech") {
            this.onStatus("waiting");
            return;
          }
          const errors = {
            "not-allowed": "permissionDenied",
            "service-not-allowed": "permissionDenied",
            "audio-capture": "captureFailed",
            "network": "networkError",
            "language-not-supported": typeof this.Recognition.install === "function" ? "modelNeeded" : "languageUnavailable",
            "phrases-not-supported": "recognitionError",
          };
          this.fail(errors[event.error] || "recognitionError");
        };
        recognition.onend = () => {
          if (this.run !== run) return;
          run.recognition = null;
          run.timer = setTimeout(() => this.listen(run), run.delay);
          run.delay = Math.min(run.delay * 2, 8000);
        };
        if (run.track) recognition.start(run.track);
        else recognition.start();
      } catch (error) {
        if (this.run === run) {
          this.fail(error.name === "NotAllowedError" ? "permissionDenied"
            : error.name === "NotSupportedError" && typeof this.Recognition.install === "function"
              ? "modelNeeded" : "recognitionError");
        }
      }
    }

    fail(status) {
      this.stop();
      this.onStatus(status);
    }

    stop() {
      const run = this.run;
      this.run = null;
      if (!run) return;
      clearTimeout(run.timer);
      if (run.recognition) {
        run.recognition.onstart = null;
        run.recognition.onresult = null;
        run.recognition.onerror = null;
        run.recognition.onend = null;
        try { run.recognition.abort(); } catch { /* Already ended. */ }
      }
    }
  }

  globalThis.CaptionRecognizer = CaptionRecognizer;
})();
