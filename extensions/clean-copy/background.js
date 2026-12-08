importScripts("clean.js");

const getS = () => chrome.storage.sync.get(CC.DEFAULTS);

// Toolbar badge: green ON / red OFF = is every normal Ctrl+C cleaned automatically?
async function baselineBadge() {
  const S = await getS();
  chrome.action.setBadgeBackgroundColor({ color: S.autoCopy ? "#16a34a" : "#dc2626" });
  chrome.action.setBadgeText({ text: S.autoCopy ? "ON" : "OFF" });
  chrome.action.setTitle({ title: "Clean Copy: automatic clean Ctrl+C is " + (S.autoCopy ? "ON (green)" : "OFF (red). Use Alt+Shift+C to copy clean") });
}
let flashTimer;
function flash(ok) {
  chrome.action.setBadgeBackgroundColor({ color: ok ? "#16a34a" : "#dc2626" });
  chrome.action.setBadgeText({ text: ok ? "✔" : "✖" });
  clearTimeout(flashTimer);
  flashTimer = setTimeout(baselineBadge, 3500);
}
baselineBadge();
chrome.runtime.onStartup.addListener(baselineBadge);
chrome.storage.onChanged.addListener((ch, area) => { if (area === "sync" && ch.autoCopy) baselineBadge(); });

function buildMenus() {
  chrome.contextMenus.removeAll(() => {
    const add = (id, title, contexts) => chrome.contextMenus.create({ id, title, contexts }, () => void chrome.runtime.lastError);
    add("cc-text", "Copy selection as clean text", ["selection"]);
    add("cc-link", "Copy link address (no tracking)", ["link"]);
    add("cc-image", "Copy image (clean, no metadata)", ["image"]);
    add("cc-imageurl", "Copy image address (no tracking)", ["image"]);
    add("cc-page", "Copy page address (no tracking)", ["page"]);
    add("cc-paste", "Paste as clean text", ["editable"]);
  });
}
chrome.runtime.onInstalled.addListener(() => {
  buildMenus(); baselineBadge();
  chrome.tabs.query({ url: ["http://*/*", "https://*/*"] }).then((tabs) => {
    for (const t of tabs) chrome.scripting.executeScript({ target: { tabId: t.id, allFrames: true }, files: ["clean.js", "content.js"] }).catch(() => {});
  });
});

// remember which frame the mouse was last in
chrome.runtime.onMessage.addListener((msg, sender, sendResponse) => {
  if (msg?.type === "CLEAN_IMAGE" && sender.tab) {
    (async () => {
      try {
        const blob = await fetchImageBlob(msg.url, msg.pageUrl);
        const res = await CC.cleanImageToPng(blob);
        if (!CC.verifyPng(res.data)) throw new Error("metadata could not be fully removed");
        sendResponse({ png: toB64(res.data), width: res.width, height: res.height });
      } catch (e) { sendResponse({ error: String(e?.message || e).slice(0, 80) }); }
    })();
    return true;
  }
  if (!sender.tab) return;
  if (msg?.type === "FLASH") flash(!!msg.ok);
  if (msg?.type === "TOAST_REQ") sendFrame(sender.tab.id, 0, { type: "TOAST", ok: msg.ok, title: msg.title, text: msg.text });
  if (msg?.type === "HOVER") chrome.storage.session.set({ ["hover" + sender.tab.id]: sender.frameId });
  if (msg?.type === "HOTKEY") trigger(sender.tab.id, sender.frameId ?? 0);
});
let lastTrigger = 0;
function trigger(tabId, frameId) {
  const now = Date.now();
  if (now - lastTrigger < 800) return;
  lastTrigger = now;
  smartCopy(tabId, frameId);
}
chrome.commands.onCommand.addListener(async (cmd) => {
  if (cmd === "clean-paste") { // only the frame that has focus acts
    const [t] = await chrome.tabs.query({ active: true, lastFocusedWindow: true });
    if (t) chrome.tabs.sendMessage(t.id, { type: "PASTE_CLEAN" }).catch(() => {});
    return;
  }
  if (cmd !== "clean-copy") return;
  const [tab] = await chrome.tabs.query({ active: true, lastFocusedWindow: true });
  if (!tab) return;
  const key = "hover" + tab.id;
  const st = await chrome.storage.session.get(key);
  trigger(tab.id, st[key] ?? 0);
});

// ---------- messaging with page scripts (injects them if the tab was open before install) ----------
async function sendFrame(tabId, frameId, msg) {
  try { return await chrome.tabs.sendMessage(tabId, msg, { frameId }); } catch {}
  try {
    await chrome.scripting.executeScript({ target: { tabId, allFrames: true }, files: ["clean.js", "content.js"] });
    return await chrome.tabs.sendMessage(tabId, msg, { frameId });
  } catch { return null; }
}
// Visible verdict: big green ✔ (clean & copied) or red ✖ (not clean / not copied) on the page + toolbar badge
function verdict(tabId, ok, title, text) {
  flash(ok);
  return getS().then((S) => { if (ok && S.toast === false) return; return sendFrame(tabId, 0, { type: "TOAST", ok, title, text }); });
}
const BLOCKED = "The browser blocked clipboard access. Click on the page once, then try again.";

async function writeClip(tabId, frameId, payload) {
  let r = await sendFrame(tabId, frameId, { type: "WRITE_CLIPBOARD", ...payload });
  if (!r?.ok && frameId !== 0) r = await sendFrame(tabId, 0, { type: "WRITE_CLIPBOARD", ...payload });
  return !!r?.ok;
}

// ---------- actions ----------
async function copySelection(tabId, frameId, sel) {
  if (sel?.images?.length) {
    const r = await sendFrame(tabId, frameId, { type: "COPY_RICH" });
    if (r?.ok) return; // the page showed the green/red result itself
  }
  const raw = sel?.text || "", img = sel?.images?.[0] || null;
  if (!raw && !img) return verdict(tabId, false, "NOTHING COPIED", "Select some text or an image first, then try again.");
  const S = await getS();
  let text;
  if (raw) {
    const r = CC.cleanText(raw, S);
    if (!CC.verifyText(r.text, S)) return verdict(tabId, false, "NOT CLEAN", "Some hidden content could not be removed. Nothing was copied.");
    text = r;
  }
  let png = null, dims = "", imgErr = "";
  if (img) {
    try {
      const res = await CC.cleanImageToPng(await fetchImageBlob(img, sel.pageUrl));
      if (!CC.verifyPng(res.data)) throw new Error("metadata could not be fully removed");
      png = toB64(res.data); dims = `${res.width}×${res.height}`;
    } catch (e) { imgErr = String(e?.message || e).slice(0, 80); }
  }
  if (!text && !png) return verdict(tabId, false, "NOT COPIED", "Couldn't copy the image: " + imgErr);
  const payload = {}; if (text) payload.text = text.text; if (png) payload.png = png;
  if (!(await writeClip(tabId, frameId, payload))) return verdict(tabId, false, "NOT COPIED", BLOCKED);
  const parts = [];
  if (text) parts.push("text"); if (png) parts.push(`image ${dims}`);
  if (img && !png) return verdict(tabId, false, "TEXT OK, IMAGE NOT", "Text copied clean, but the image failed: " + imgErr);
  return verdict(tabId, true, "CLEAN", parts.join(" + ") + " copied · " + (text ? CC.summary(text.report) : "no metadata"));
}
async function copyUrl(tabId, frameId, url, label) {
  if (!url) return verdict(tabId, false, "NOTHING COPIED", "No address found.");
  const S = await getS();
  const r = S.stripTracking ? CC.cleanUrl(url) : { url, removed: [] };
  if (S.stripTracking && CC.cleanUrl(r.url).removed.length) return verdict(tabId, false, "NOT CLEAN", "Tracking could not be fully removed.");
  if (!(await writeClip(tabId, frameId, { text: r.url }))) return verdict(tabId, false, "NOT COPIED", BLOCKED);
  const changed = r.url !== url;
  return verdict(tabId, true, "CLEAN", `${label} copied · ` + (changed ? `removed ${r.removed.length || "tracking"} tracking part(s)` : "no tracking found"));
}

let ruleCounter = 1000;
async function fetchImageBlob(url, pageUrl) {
  let ruleId = null;
  if (/^https?:/i.test(url) && /^https?:/i.test(pageUrl || "")) {
    ruleId = ruleCounter++; if (ruleCounter > 1900) ruleCounter = 1000;
    try {
      await chrome.declarativeNetRequest.updateSessionRules({
        removeRuleIds: [ruleId],
        addRules: [{ id: ruleId, priority: 1,
          action: { type: "modifyHeaders", requestHeaders: [{ header: "referer", operation: "set", value: pageUrl.split("#")[0] }] },
          condition: { requestDomains: [new URL(url).hostname], initiatorDomains: [chrome.runtime.id], resourceTypes: ["xmlhttprequest", "image", "other"] } }]
      });
    } catch { ruleId = null; }
  }
  try {
    try { const r = await fetch(url, { credentials: "omit" }); if (r.ok) return await r.blob(); } catch {}
    const r2 = await fetch(url, { credentials: "include" });
    if (!r2.ok) throw new Error("HTTP " + r2.status);
    return await r2.blob();
  } finally { if (ruleId !== null) chrome.declarativeNetRequest.updateSessionRules({ removeRuleIds: [ruleId] }).catch(() => {}); }
}
function toB64(u8) { let s = ""; for (let i = 0; i < u8.length; i += 0x8000) s += String.fromCharCode.apply(null, u8.subarray(i, i + 0x8000)); return btoa(s); }

async function copyImage(tabId, frameId, { useContext, fallbackUrl }) {
  const found = await sendFrame(tabId, frameId, { type: "FIND_IMAGE", useContext });
  const url = found?.url || fallbackUrl;
  if (!url) return verdict(tabId, false, "NOTHING COPIED", "No image found here. Hover over an image first.");
  try {
    const blob = await fetchImageBlob(url, found?.pageUrl);
    const res = await CC.cleanImageToPng(blob);
    if (!CC.verifyPng(res.data)) return verdict(tabId, false, "NOT CLEAN", "Image still has extra data. Nothing was copied.");
    if (!(await writeClip(tabId, frameId, { png: toB64(res.data) }))) return verdict(tabId, false, "NOT COPIED", BLOCKED);
    return verdict(tabId, true, "CLEAN", `Image ${res.width}×${res.height} copied · pixels only, no metadata`);
  } catch (e) {
    return verdict(tabId, false, "NOT COPIED", "Couldn't copy this image: " + String(e.message || e).slice(0, 90));
  }
}

// Alt+Shift+C: selected text first, otherwise the image under the cursor
async function smartCopy(tabId, frameId) {
  for (const f of [...new Set([frameId, 0])]) {
    const sel = await sendFrame(tabId, f, { type: "GET_SELECTION" });
    if (sel?.text || sel?.images?.length) return copySelection(tabId, f, sel);
  }
  const found = await sendFrame(tabId, frameId, { type: "FIND_IMAGE", useContext: false });
  if (found?.url) return copyImage(tabId, frameId, { useContext: false });
  return verdict(tabId, false, "NOTHING COPIED", "Select some text (or hover an image) and press Alt+Shift+C again.");
}

async function handleMenu(info, tab) {
  if (!tab) return;
  const frameId = info.frameId ?? 0;
  switch (info.menuItemId) {
    case "cc-text": {
      const sel = await sendFrame(tab.id, frameId, { type: "GET_SELECTION" });
      return copySelection(tab.id, frameId, { text: sel?.text || info.selectionText || "", images: sel?.images || [], pageUrl: sel?.pageUrl || info.pageUrl });
    }
    case "cc-paste": return chrome.tabs.sendMessage(tab.id, { type: "PASTE_CLEAN" }, { frameId }).catch(() => {});
    case "cc-link": return copyUrl(tab.id, frameId, info.linkUrl, "Link");
    case "cc-page": return copyUrl(tab.id, frameId, info.pageUrl || tab.url, "Page address");
    case "cc-image": return copyImage(tab.id, frameId, { useContext: true, fallbackUrl: info.mediaType === "image" ? info.srcUrl : null });
    case "cc-imageurl": return copyUrl(tab.id, frameId, info.srcUrl, "Image address");
  }
}
chrome.contextMenus.onClicked.addListener(handleMenu);
