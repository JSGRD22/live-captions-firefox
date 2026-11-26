> NOTE: This project is entirely LLM-generated. Use at your own risk.

# Live Captions

A minimal Firefox extension for captioning page media or microphone input with
`SpeechRecognition`. Requires Firefox 160+.

## Audio sources

**Page media** finds playing audio and video elements, including accessible
`srcObject` streams, open shadow roots, and same-origin frames. It combines
multiple audio tracks when necessary.

**Microphone** calls `SpeechRecognition.start()` without an audio track. Allow
Firefox's microphone request when prompted. It uses the input selected by the
browser and operating system. For device audio, configure a loopback device or a
monitor source as the input before starting captions.

## Controls

Drag the caption window to move it, or drag any edge or corner to resize it.
Focus the window with Tab to move it with arrow keys or resize it with
Alt+arrow keys. Hold Shift for larger steps.
**Close** stops recognition and removes the overlay.

Font size and background transparency apply immediately. Changing the source
stops the current session; press Start to use the new source. Changing the language
in an active session checks the new model and restarts recognition automatically.
**Reset position** restores the default size and centre-bottom position.
**Reset defaults** also restores Page media, English (US), 24 px text, and 20%
background transparency. Settings and overlay geometry apply across tabs and are
saved locally. Caption text is kept only in memory and the overlay, not in storage.

## Development

Use Python 3.10+ to build and Node.js 22+ to run tests:

```sh
npm run build
npm run check
npm run package
```

`build` compiles PO files into `extension/_locales/*/messages.json`. `check`
validates catalog consistency and runs tests for capture ownership, source routing,
recognition restarts, waiting for playback, model downloads, cancellation, settings,
and edge resizing within viewport bounds. `package`
creates an unsigned package in `dist` containing only extension files.

The generated `extension/_locales/` catalogs are kept in version control so a fresh
checkout can be loaded in Firefox without a build step. Rebuild them after changing
PO files. Build output in `dist/`, caches, and local configuration are ignored.

Edit translations in `po/en.po`, `po/zh_CN.po`, or `po/zh_TW.po`, then rebuild.
`msgid` is the English source text and `msgctxt` is the stable Firefox message key.
Add a matching entry to every catalog for new interface text. New locales use the
same naming convention as Firefox locale directories. The compiler supports the
singular messages used here and rejects missing, fuzzy, or stale translations.

The scripts have separate roles: `common.js` validates settings and geometry,
`media.js` captures page media, `recognizer.js` owns recognition sessions,
`overlay.js` owns the overlay, and `content.js` coordinates them. The background
script injects these only when Start is pressed. The popup manages settings and
the current tab. Permissions are limited to `activeTab`, `scripting`, and `storage`.

## Browser verification

Automated tests use browser API doubles. They do not establish compatibility with
Firefox's native recognition engine or a particular website. Before release,
verify these flows in Firefox:

- Play an unprotected recording with speech. Start Page media captions, then stop
  them and confirm that playback continues.
- Start Page media before playback. Confirm **Waiting for media**, then play audio
  and confirm captions begin without another Start. Stop while waiting and confirm
  later playback does not start captions or prompt for a microphone.
- Start Microphone, test both allowing and denying permission, and test a system
  loopback input.
- Select a language that needs downloading before any audio plays. Start captions,
  click the overlay's download action, and check Firefox's permission
  flow. Close the popup, switch tabs, and confirm installation finishes. Close the
  overlay during installation and confirm it stays closed when installation
  finishes. Start captions again during installation and confirm that it shows the
  same download and resumes captions afterward. Test refused and failed downloads.
- Drag the window and each edge and corner, test keyboard controls, shrink the
  browser window, and test both reset buttons. Change font size and transparency
  while captioning.
- Check English, Simplified Chinese, and Traditional Chinese Firefox interfaces.
  Navigate away and confirm recognition stops.
