# Clean Copy

Copy and paste **text, links and images** without hidden metadata, with a clear **green ✔ / red ✖** result every time.

## Features
- **Ctrl+C is clean by default.** Copies plain text only (no HTML, no source page), removes zero-width/tag characters and odd spaces, and strips tracking from links (`utm_*`, `fbclid`, `gclid`, redirect wrappers; Amazon/Flipkart/YouTube/AliExpress cleanup). Sites that try to append "Read more at…" are blocked (Google Docs/Sheets/Slides/Figma are skipped).
- **Text + image together:** select both and press Ctrl+C. The clipboard gets clean text, a clean formatted copy with the picture embedded (no styles/classes/tracking), and a clean PNG, so rich editors paste both.
- **Right-click:** copy selection / link / image / image address / page address clean, and **Paste as clean text**.
- **Shortcuts:** `Alt+Shift+C` copy clean (selected text, else the image under the cursor), `Alt+Shift+V` paste clean. A backup handler uses the physical keys, so they work on any keyboard layout.
- **Clean paste:** Ctrl+V into text boxes inserts clean plain text. If a box refuses, it pastes normally, never an empty paste.
- **Visible verdicts:** green ✔ "CLEAN" or red ✖ "NOT CLEAN / NOTHING COPIED / NOTHING TO PASTE" on the page, plus a green/red toolbar badge.
- **Clipboard checker:** the popup shows what is on your clipboard (text, formatting, image) and whether it's clean.
- **Inspector:** paste text in the popup to see invisible characters like `⟦U+200B⟧`.

## Install
`brave://extensions` → Developer mode → **Load unpacked** → select this folder (the one containing `manifest.json`). Refresh open tabs.

## Limits
- Plain boxes (Notepad, search bars) can't hold pictures; some editors strip images embedded in pasted formatting.
- Direction marks (LRM/RLM) are only removed if you enable "also remove text-direction marks" (not for Arabic/Hebrew).
- On Windows the browser may add the source page address to the formatted part of the clipboard; the plain-text and image-only parts have no such label.
- Removing metadata does not change who owns the content. See [../../docs/RESPONSIBLE_USE.md](../../docs/RESPONSIBLE_USE.md).
