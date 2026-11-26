(() => {
  async function send(tabId, command) {
    return browser.tabs.sendMessage(tabId, { target: "captions", command });
  }

  browser.runtime.onMessage.addListener((message, sender) => {
    if (sender.id !== browser.runtime.id || message?.target !== "background") return;
    return (async () => {
      const { tabId, command } = message;
      if (!Number.isInteger(tabId)) return { active: false, status: "pageUnavailable" };
      if (!["status", "start", "stop", "resetPosition"].includes(command)) return;

      if (command === "start") {
        try {
          await browser.scripting.executeScript({
            target: { tabId },
            files: ["common.js", "media.js", "recognizer.js", "overlay.js", "content.js"],
          });
        } catch {
          return { active: false, status: "pageUnavailable" };
        }
      }
      try {
        return await send(tabId, command);
      } catch {
        return { active: false, status: command === "status" ? "" : "pageUnavailable" };
      }
    })();
  });
})();
