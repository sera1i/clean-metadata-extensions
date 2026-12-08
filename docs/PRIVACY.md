# Privacy

These extensions are designed to keep your data on your computer.

**What they do not do**
- No analytics, telemetry, advertising or tracking of any kind.
- No accounts, no servers run by the authors, no third-party services.
- They never read your browsing history, passwords or form contents.

**What they do**
- When you save or copy an image, the extension downloads that image from the website that hosts it (the same address your browser already uses), processes it locally, and discards it after saving/copying. Files are only kept where you choose to save them.
- Clean Copy reads the text/image you select, or the clipboard when you click **Check my clipboard** / paste, and processes it locally.
- Settings are stored with `chrome.storage.sync`. If you use browser sync, your browser may sync these settings between your devices through your own browser account. They contain only preferences (for example "image quality: lossless"), never page content.
- Clean WebP Saver can remember a save folder you picked. That folder permission is stored locally in the browser (IndexedDB) and is never sent anywhere.

**Network requests**
Only the image request described above, sent to the site that hosts the image. If that request fails without cookies, the extension may retry with your cookies (this can be turned off in Clean WebP Saver settings).

If you fork or modify these extensions, please keep this statement accurate for your version.
