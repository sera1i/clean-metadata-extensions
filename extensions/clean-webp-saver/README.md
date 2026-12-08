# Clean WebP Saver

Right-click any image → **Save image as WebP (no metadata)**. Or hover it and press **Alt+Shift+S**.

## Features
- **Metadata-free by construction:** the image is decoded to pixels and re-encoded as a brand-new WebP, so EXIF, GPS, XMP, IPTC, ICC profiles and comments cannot carry over. The saved file is re-checked, and any leftover metadata chunk is cut out.
- **Finds the best version of the image:** compares zoom links, `srcset`, `<picture>` sources and lazy-load attributes, and keeps the highest-resolution one.
- **Works on more than `<img>`:** CSS background images, canvas, inline SVG, `blob:`/`data:` images, and images under transparent overlays.
- **Quality:** Lossless (default), High (95%) or Balanced (85%); optional maximum width/height.
- **Numbering per page:** `image1`, `image2`, … restarting on every new page (prefix configurable), or a filename template (`{name} {domain} {date} {time} {w} {h}`).
- **Save folder:** pick any folder once (File System Access API) and files go straight there with no dialog, or use a sub-folder of Downloads. Falls back to a normal download if the folder isn't available.
- **Clear feedback:** an on-page message after every save, plus error notifications.
- **Shortcut that works on any keyboard layout:** a backup `Alt+Shift+S` handler uses the physical key, so it also works on Hindi/Bengali layouts.

## Install
`brave://extensions` → Developer mode → **Load unpacked** → select this folder (the one containing `manifest.json`). Refresh open tabs.

## Settings
Click the extension icon: quality, max size, numbering, filename template, save folder, cookies retry, on-page messages. Change the keyboard shortcut at `brave://extensions/shortcuts`.

## Limits
- Animated GIF/WebP are saved as a single frame; SVG is rasterised to 2048 px on its long side.
- After restarting the browser, the browser may revoke access to your chosen folder. The extension then saves to Downloads and tells you to click **Re-allow folder**.
- Removing metadata does not change copyright or remove visible watermarks. See [../../docs/RESPONSIBLE_USE.md](../../docs/RESPONSIBLE_USE.md).
