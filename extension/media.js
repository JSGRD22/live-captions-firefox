(() => {
  if (globalThis.CaptionMedia) return;

  function elements(root, found = []) {
    for (const element of root.querySelectorAll("*")) {
      if (element.matches("audio, video")) found.push(element);
      if (element.shadowRoot) elements(element.shadowRoot, found);
      if (element.localName === "iframe") {
        try {
          if (element.contentDocument) elements(element.contentDocument, found);
        } catch { /* Cross-origin frames need their own permission. */ }
      }
    }
    return found;
  }

  function audioTracks(stream) {
    const usable = () => stream.getAudioTracks().filter((track) =>
      track.readyState === "live" && !track.muted && track.enabled !== false,
    );
    if (usable().length) return Promise.resolve(usable());
    return new Promise((resolve) => {
      const events = new AbortController();
      const finish = () => {
        clearTimeout(timer);
        events.abort();
        resolve(usable());
      };
      const watch = () => {
        if (usable().length) finish();
        else {
          for (const track of stream.getAudioTracks()) {
            track.addEventListener("unmute", watch, { once: true, signal: events.signal });
          }
        }
      };
      const timer = setTimeout(finish, 750);
      stream.addEventListener("addtrack", watch, { signal: events.signal });
      watch();
    });
  }

  async function capture(root = document) {
    const media = elements(root).filter((element) =>
      !element.paused && !element.ended && element.readyState >= 2,
    );
    if (!media.length) throw new Error("noMedia");

    const owned = [];
    const streams = [];
    const tracks = [];
    const seen = new Set();
    let context;
    const release = () => {
      for (const track of owned) track.stop();
      for (const stream of streams) {
        for (const track of stream.getTracks()) track.stop();
      }
      if (context) void context.close().catch(() => {});
    };
    try {
      await Promise.all(media.map(async (element) => {
        try {
          // Clone existing streams so cleanup never stops a call's original tracks.
          if (element.srcObject instanceof MediaStream) {
            const clones = [];
            for (const track of element.srcObject.getAudioTracks()) {
              if (track.readyState !== "live" || seen.has(track.id)) continue;
              seen.add(track.id);
              const clone = track.clone();
              owned.push(clone);
              clones.push(clone);
            }
            if (clones.length) tracks.push(...await audioTracks(new MediaStream(clones)));
          } else {
            const method = element.captureStream || element.mozCaptureStream;
            if (!method) return;
            const stream = method.call(element);
            streams.push(stream);
            // Firefox can add or unmute captured tracks after captureStream() returns.
            tracks.push(...await audioTracks(stream));
          }
        } catch { /* Try other players when one is protected or inaccessible. */ }
      }));
      if (!tracks.length) throw new Error("noMediaAudio");

      let track = tracks[0];
      const sources = [];
      if (tracks.length > 1) {
        context = new AudioContext();
        const destination = context.createMediaStreamDestination();
        for (const input of tracks) {
          const source = context.createMediaStreamSource(new MediaStream([input]));
          source.connect(destination);
          sources.push(source);
        }
        track = destination.stream.getAudioTracks()[0];
        owned.push(track);
        let timer;
        try {
          await Promise.race([
            context.resume(),
            new Promise((_, reject) => {
              timer = setTimeout(() => reject(new Error("autoplayBlocked")), 3000);
            }),
          ]);
        } finally {
          clearTimeout(timer);
        }
      }
      return { track, inputs: tracks, sources, release };
    } catch (error) {
      release();
      throw error;
    }
  }

  async function wait(signal, onWaiting, root = document) {
    while (!signal.aborted) {
      try {
        const result = await capture(root);
        if (!signal.aborted) return result;
        result.release();
      } catch (error) {
        if (!["noMedia", "noMediaAudio"].includes(error.message)) throw error;
        if (!signal.aborted) onWaiting(error.message === "noMedia" ? "waitingMedia" : "noMediaAudio");
      }
      if (signal.aborted) break;
      await new Promise((resolve) => {
        const finish = () => {
          clearTimeout(timer);
          signal.removeEventListener("abort", finish);
          resolve();
        };
        const timer = setTimeout(finish, 500);
        signal.addEventListener("abort", finish, { once: true });
        if (signal.aborted) finish();
      });
    }
    throw new Error("cancelled");
  }

  globalThis.CaptionMedia = Object.freeze({ capture, wait });
})();
