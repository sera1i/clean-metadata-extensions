# Clean Metadata Extensions

Small, dependency-free browser extensions (Manifest V3) that help you **save and copy things without hidden metadata**. They work in Brave, Chrome, Edge and other Chromium browsers. Everything runs locally in your browser: no servers, no accounts, no analytics.

| Extension | What it does | Version |
|---|---|---|
| [**Clean WebP Saver**](extensions/clean-webp-saver) | Right-click (or press `Alt+Shift+S` over) any image and save the **highest-quality version as WebP** with all metadata (EXIF, GPS, XMP, IPTC, ICC) removed. | 2.5.0 |
| [**Clean Copy**](extensions/clean-copy) | Copy and paste **text, links and images** with no hidden extras: no formatting, tracking parameters, zero-width characters or image metadata. Shows a **green ✔ / red ✖** result every time. | 1.5.0 |

## Install (Brave / Chrome / Edge)

1. Download this repository (green **Code** button → *Download ZIP*) and unzip it, or download a ready-made zip from the **Releases** page.
2. Open `brave://extensions` (or `chrome://extensions`).
3. Turn on **Developer mode**.
4. Click **Load unpacked** and choose the extension folder, the one that **directly contains `manifest.json`** (for example `extensions/clean-copy`).
5. Refresh any tabs that were already open.

## How the metadata removal works

- **Images:** the picture is decoded to raw pixels and re-encoded from scratch, so EXIF, GPS, XMP, IPTC, ICC profiles and comments cannot survive. The result is then re-checked, and any leftover metadata chunks are cut out.
- **Text:** copied as plain text only (no HTML, no source page). Hidden zero-width/tag characters, odd spaces and URL tracking parameters (`utm_*`, `fbclid`, `gclid`, redirect wrappers, …) are removed. Bengali/Hindi/Arabic joiner characters are kept so real text is never corrupted.

## Permissions (why they are needed)

| Permission | Used for |
|---|---|
| `host_permissions: <all_urls>` | Fetching the image you chose to save/copy from whatever site hosts it, and running the page helper that finds the image or selection under your cursor. |
| `contextMenus` | The right-click entries. |
| `downloads` *(Saver)* | Saving the finished file. |
| `offscreen` *(Saver)* | A hidden page that decodes/encodes images and writes to your chosen folder. |
| `declarativeNetRequest` | Sends the page address as the `Referer` header when fetching an image, like your browser does, so hotlink-protected images still load. |
| `scripting` | Injecting the page helper into tabs that were already open. |
| `storage` | Your settings. |
| `notifications` *(Saver)* | Error messages. |
| `clipboardRead` / `clipboardWrite` *(Clean Copy)* | Writing the clean copy, and the "check my clipboard" panel. |

See [docs/PRIVACY.md](docs/PRIVACY.md) for the full privacy statement.

## Limits (honest list)

- Removing metadata does **not** remove visible watermarks, and it does **not** change who owns an image or text. See [docs/RESPONSIBLE_USE.md](docs/RESPONSIBLE_USE.md).
- Animated GIF/WebP are saved as a single frame in Clean WebP Saver; SVG is rasterised to 2048 px.
- Plain text boxes (Notepad, search bars) cannot hold pictures; some editors strip images embedded in pasted formatting.
- Browser pages (`brave://…`), the web store and PDF viewers cannot be used by extensions.
- On Windows the browser may attach the source page address to the *formatted* part of a clipboard copy; the plain-text and image-only parts have no such label.
- Tested in desktop Chromium; not published on any extension store.

## Development

There is no build step, the folders are the extensions. Quick checks:

```bash
# syntax-check all scripts and manifests
for f in $(find extensions -name '*.js'); do node --check "$f"; done
for m in extensions/*/manifest.json; do node -e "JSON.parse(require('fs').readFileSync('$m','utf8'))"; done
```

Releases: push a tag like `v1.0.0` and the GitHub Action in `.github/workflows/release.yml` attaches one zip per extension to the release.

## License

[MIT](LICENSE). Use it, change it, share it. Please also read the responsible-use note.
