// Clean WebP Saver – service worker
const MENU_ID = "save-clean-webp";
const DEFAULTS = {
  quality: "lossless",   // lossless | high | balanced
  maxDim: 0,             // 0 = keep original size
  autoPick: true,        // compare all versions found, keep the biggest
  askWhere: false,       // show "Save as" dialog
  subfolder: "",         // e.g. "store-images"
  numbering: true,       // image1, image2 ... restarting on every new page
  numberPrefix: "image", // name used before the number
  template: "{name}",    // used only when numbering is off: {name} {domain} {date} {time} {w} {h}
  toast: true,           // show on-page confirmation
  sendCookies: true      // retry with cookies if a site refuses the cookie-less download
};

const getSettings = () => chrome.storage.sync.get(DEFAULTS);

// Put the page script into tabs that were already open when the extension was installed/updated
async function injectIntoOpenTabs() {
  const tabs = await chrome.tabs.query({ url: ["http://*/*", "https://*/*"] });
  for (const t of tabs) {
    chrome.scripting.executeScript({ target: { tabId: t.id, allFrames: true }, files: ["content.js"] }).catch(() => {});
  }
}

chrome.runtime.onInstalled.addListener(async (details) => {
  injectIntoOpenTabs();
  // One-time reset: the "Ask where to save" dialog always opens in Downloads, so make sure it is off.
  if (details.reason === "update") {
    const flag = await chrome.storage.local.get("migratedAsk24");
    if (!flag.migratedAsk24) {
      await chrome.storage.sync.set({ askWhere: false });
      await chrome.storage.local.set({ migratedAsk24: true });
    }
  }
  chrome.contextMenus.removeAll(() => {
    chrome.contextMenus.create({
      id: MENU_ID,
      title: "Save image as WebP (no metadata)",
      contexts: ["image", "video", "page", "frame", "link"]
    });
  });
});

chrome.action.onClicked.addListener(() => chrome.runtime.openOptionsPage());

chrome.contextMenus.onClicked.addListener((info, tab) => {
  if (info.menuItemId !== MENU_ID || !tab) return;
  saveFromTab(tab.id, {
    frameId: info.frameId ?? 0,
    useContext: true,
    fallbackUrl: info.mediaType === "image" ? info.srcUrl : null
  });
});

// Remember which frame the mouse was last in (for the keyboard shortcut)
// Two ways to trigger the shortcut (browser command + in-page key). Ignore double triggers.
let lastTrigger = 0;
function trigger(tabId, frameId) {
  const now = Date.now();
  if (now - lastTrigger < 800) return;
  lastTrigger = now;
  saveFromTab(tabId, { frameId, useContext: false });
}

chrome.runtime.onMessage.addListener((msg, sender, sendResponse) => {
  if (msg?.type === "ENSURE_OFFSCREEN") { // options page asks this before opening the folder picker
    ensureOffscreen().then(() => sendResponse(true), () => sendResponse(false));
    return true;
  }
  if (!sender.tab) return;
  if (msg?.type === "HOVER") {
    chrome.storage.session.set({ ["hover" + sender.tab.id]: sender.frameId });
  } else if (msg?.type === "HOTKEY") {
    trigger(sender.tab.id, sender.frameId ?? 0);
  }
});

chrome.commands.onCommand.addListener(async (cmd) => {
  if (cmd !== "save-under-cursor") return;
  const [tab] = await chrome.tabs.query({ active: true, lastFocusedWindow: true });
  if (!tab) return;
  const key = "hover" + tab.id;
  const st = await chrome.storage.session.get(key);
  trigger(tab.id, st[key] ?? 0);
});

async function saveFromTab(tabId, { frameId = 0, useContext, fallbackUrl }) {
  let tab;
  try { tab = await chrome.tabs.get(tabId); } catch { return; }
  const settings = await getSettings();
  badge("…", "#2563eb");
  try {
    let found = await chrome.tabs
      .sendMessage(tabId, { type: "FIND_IMAGE", useContext }, { frameId })
      .catch(() => null);
    if (!found) {
      // Tab was opened before the extension was installed: inject the page script now.
      try {
        await chrome.scripting.executeScript({ target: { tabId, allFrames: true }, files: ["content.js"] });
        found = await chrome.tabs
          .sendMessage(tabId, { type: "FIND_IMAGE", useContext }, { frameId })
          .catch(() => null);
      } catch {}
    }

    if (found?.noPointer && !fallbackUrl) {
      toast(tabId, settings, "Ready! Move the mouse over the image and press Alt+Shift+S again.", "warn");
      badge("", "#000", true);
      return;
    }
    const urls = [...(found?.candidates || [])];
    if (fallbackUrl && !urls.includes(fallbackUrl)) urls.push(fallbackUrl);
    if (!urls.length) {
      toast(tabId, settings, "No image found here. Hover the image and press Alt+Shift+S.", "warn");
      badge("?", "#d97706", true);
      return;
    }

    const pageUrl = (found?.pageUrl || tab.url || "").split("#")[0];
    const res = await convert(urls.slice(0, 6), pageUrl, settings);
    if (!res.ok) throw new Error(res.error);

    const num = settings.numbering !== false ? await nextNumber(tabId, tab.url || pageUrl) : 0;
    const filename = buildFilename(res.srcUsed, pageUrl, res, settings, num);
    // 1) Preferred: write straight into the folder chosen in settings (no dialog)
    const w = await chrome.runtime
      .sendMessage({ target: "offscreen", type: "WRITE", blobId: res.blobId, path: filename })
      .catch(() => null);
    let where = "";
    if (w?.ok) {
      where = ` → ${w.folder}/${w.path}`;
    } else {
      // 2) Fallback: normal browser download
      await chrome.downloads.download({
        url: res.objectUrl,
        filename,
        saveAs: !!settings.askWhere,
        conflictAction: "uniquify"
      });
      if (w?.reason === "permission") {
        notify(`Access to folder "${w.folder}" expired (browser restart). Saved to Downloads instead. Open the extension and click "Re-allow folder".`);
      }
    }

    const kb = res.bytes > 1048576 ? (res.bytes / 1048576).toFixed(1) + " MB" : Math.round(res.bytes / 1024) + " KB";
    toast(tabId, settings, `Saved ${res.width}×${res.height} WebP · ${kb} · metadata-free ✓${where}`, "ok");
    badge("OK", "#16a34a", true);
  } catch (e) {
    const msg = String(e?.message || e);
    if (/cancel/i.test(msg)) { badge("", "#000", true); return; }
    console.error("[Clean WebP Saver]", e);
    toast(tabId, settings, "Couldn't save this image: " + msg.slice(0, 140), "err");
    badge("ERR", "#dc2626", true);
  }
}

// ---------- offscreen document (does fetch/decode/encode) ----------
let creating = null;
async function ensureOffscreen() {
  const ctxs = await chrome.runtime.getContexts({ contextTypes: ["OFFSCREEN_DOCUMENT"] });
  if (ctxs.length) return;
  if (!creating) {
    creating = chrome.offscreen
      .createDocument({
        url: "offscreen.html",
        reasons: ["BLOBS", "DOM_PARSER"],
        justification: "Decode images (incl. SVG) and re-encode them as metadata-free WebP."
      })
      .finally(() => (creating = null));
  }
  await creating;
}

let ruleCounter = 1000;
async function convert(candidates, pageUrl, settings) {
  await ensureOffscreen();
  const hosts = [...new Set(candidates.filter((u) => /^https?:/i.test(u)).map((u) => new URL(u).hostname))];
  let ruleId = null;
  // Send the page URL as Referer (like the browser does when showing the image),
  // so sites that check the Referer still serve the full image.
  if (hosts.length && /^https?:/i.test(pageUrl)) {
    ruleId = ruleCounter++;
    if (ruleCounter > 1900) ruleCounter = 1000;
    try {
      await chrome.declarativeNetRequest.updateSessionRules({
        removeRuleIds: [ruleId],
        addRules: [{
          id: ruleId,
          priority: 1,
          action: { type: "modifyHeaders", requestHeaders: [{ header: "referer", operation: "set", value: pageUrl }] },
          condition: { requestDomains: hosts, initiatorDomains: [chrome.runtime.id], resourceTypes: ["xmlhttprequest", "image", "other"] }
        }]
      });
    } catch { ruleId = null; }
  }
  try {
    let res;
    for (let i = 0; i < 10 && !res; i++) {
      res = await chrome.runtime.sendMessage({ target: "offscreen", type: "CONVERT", candidates, settings }).catch(() => null);
      if (!res) await new Promise((r) => setTimeout(r, 300));
    }
    return res || { ok: false, error: "Image converter did not respond. Reload the extension." };
  } finally {
    if (ruleId !== null) chrome.declarativeNetRequest.updateSessionRules({ removeRuleIds: [ruleId] }).catch(() => {});
  }
}

// ---------- per-page numbering ----------
// Counter lives per tab. Saving on a different page (different URL) restarts at 1.
const pageKey = (u) => { try { const x = new URL(u); return x.origin + x.pathname + x.search; } catch { return String(u || ""); } };
let numberLock = Promise.resolve();
function nextNumber(tabId, tabUrl) {
  const run = async () => {
    const key = "count" + tabId, url = pageKey(tabUrl);
    const st = (await chrome.storage.session.get(key))[key];
    const n = st && st.url === url ? st.n + 1 : 1;
    await chrome.storage.session.set({ [key]: { url, n } });
    return n;
  };
  const p = numberLock.then(run, run);
  numberLock = p.catch(() => {});
  return p;
}
chrome.tabs.onRemoved.addListener((tabId) => chrome.storage.session.remove("count" + tabId));

// ---------- helpers ----------
const cleanSeg = (s) =>
  String(s).replace(/[\\/:*?"<>|\u0000-\u001f]+/g, "_").replace(/^\.+|\.+$/g, "").trim().slice(0, 100);

function buildFilename(srcUrl, pageUrl, res, s, num) {
  let name = "image";
  try {
    if (/^https?:/i.test(srcUrl)) {
      const last = new URL(srcUrl).pathname.split("/").filter(Boolean).pop() || "";
      name = decodeURIComponent(last).replace(/\.[a-z0-9]{2,5}$/i, "") || "image";
    }
  } catch {}
  let domain = "";
  try { domain = new URL(pageUrl).hostname.replace(/^www\./, ""); } catch {}
  const now = new Date();
  const date = now.toISOString().slice(0, 10);
  const time = now.toTimeString().slice(0, 8).replace(/:/g, "-");
  let base = (s.template || "{name}")
    .replace(/\{name\}/g, name).replace(/\{domain\}/g, domain)
    .replace(/\{date\}/g, date).replace(/\{time\}/g, time)
    .replace(/\{w\}/g, res.width).replace(/\{h\}/g, res.height);
  if (s.numbering !== false && num) base = (cleanSeg(s.numberPrefix || "image") || "image") + num;
  base = cleanSeg(base) || "image";
  const sub = (s.subfolder || "").split(/[\\/]+/).map(cleanSeg).filter(Boolean).join("/");
  return (sub ? sub + "/" : "") + base + ".webp";
}

function notify(text) {
  chrome.notifications.create({
    type: "basic", iconUrl: "icons/128.png", title: "Clean WebP Saver", message: text
  }).catch?.(() => {});
}

function toast(tabId, settings, text, kind) {
  if (kind === "err" || kind === "warn") notify(text);
  if (settings.toast === false) return;
  chrome.tabs.sendMessage(tabId, { type: "TOAST", text, kind }, { frameId: 0 }).catch(() => {});
}

let badgeTimer;
function badge(text, color, autoClear) {
  chrome.action.setBadgeBackgroundColor({ color });
  chrome.action.setBadgeText({ text });
  clearTimeout(badgeTimer);
  if (autoClear) badgeTimer = setTimeout(() => chrome.action.setBadgeText({ text: "" }), 3000);
}
