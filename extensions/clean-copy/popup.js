const $ = (id) => document.getElementById(id);
const KEYS = ["invisible", "oddSpaces", "stripTracking", "tidy", "aggressive", "autoCopy", "blockHooks", "cleanPaste", "toast", "warnNormal"];
let S = { ...CC.DEFAULTS };

(async () => {
  S = await chrome.storage.sync.get(CC.DEFAULTS);
  for (const k of KEYS) $(k).checked = !!S[k];
  pill();
})();
function pill() {
  const el = $("pill");
  el.className = "pill " + (S.autoCopy ? "on" : "off");
  el.textContent = S.autoCopy ? "✔ GREEN: every Ctrl+C is copied clean" : "✖ RED: normal Ctrl+C is NOT clean. Use Alt+Shift+C, or tick 'Make every Ctrl+C plain & clean' below";
}
for (const k of KEYS) $(k).addEventListener("change", () => { S[k] = $(k).checked; chrome.storage.sync.set({ [k]: S[k] }); refresh(); pill(); });

const msg = (t, bad) => { $("msg").textContent = (bad ? "✖ " : "✔ ") + t; $("msg").style.color = bad ? "#b91c1c" : "#15803d"; };

$("cleanClip").addEventListener("click", async () => {
  try {
    const items = await navigator.clipboard.read();
    for (const it of items) {
      const imgType = it.types.find((t) => t.startsWith("image/"));
      if (imgType) {
        const r = await CC.cleanImageToPng(await it.getType(imgType));
        await navigator.clipboard.write([new ClipboardItem({ "image/png": new Blob([r.data], { type: "image/png" }) })]);
        return msg(`Clipboard image cleaned ✓ (${r.width}×${r.height}, pixels only)`);
      }
      if (it.types.includes("text/plain")) {
        const t = await (await it.getType("text/plain")).text();
        const r = CC.cleanText(t, S);
        await navigator.clipboard.writeText(r.text);
        return msg("Clipboard cleaned ✓ (plain text only; " + CC.summary(r.report) + ")");
      }
    }
    msg("The clipboard is empty.", true);
  } catch (e) { msg("Could not read the clipboard: " + e.message, true); }
});

function refresh() {
  const t = $("box").value;
  const show = t.length > 0;
  $("preview").hidden = !show; $("copyClean").hidden = !show;
  if (!show) { $("rep").textContent = ""; return; }
  const r = CC.cleanText(t, S);
  $("rep").textContent = "Found: " + (CC.summary(r.report).replace("removed ", "") || "nothing hidden");
  $("preview").textContent = CC.reveal(t);
}
$("box").addEventListener("input", refresh);
$("copyClean").addEventListener("click", async () => {
  await navigator.clipboard.writeText(CC.cleanText($("box").value, S).text);
  msg("Cleaned text copied ✓");
});

// ---------- is the extension working on this page? ----------
(async () => {
  const el = $("pageStatus");
  const set = (ok, text) => { el.className = "pill " + (ok ? "on" : "off"); el.textContent = (ok ? "✔ " : "✖ ") + text; };
  try {
    const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
    if (!tab || !/^https?:/i.test(tab.url || "")) return set(false, "This kind of page (browser page / store / PDF) can't be used by extensions. Try a normal website.");
    let r = await chrome.tabs.sendMessage(tab.id, { type: "PING" }).catch(() => null);
    if (!r) {
      await chrome.scripting.executeScript({ target: { tabId: tab.id, allFrames: true }, files: ["clean.js", "content.js"] }).catch(() => {});
      r = await chrome.tabs.sendMessage(tab.id, { type: "PING" }).catch(() => null);
    }
    if (r) set(true, "Clean Copy is active on this page (" + r.host + ")");
    else set(false, "Clean Copy could not start on this page. Refresh the page (F5) and open this window again.");
  } catch (e) { set(false, "Could not check this page: " + e.message); }
})();

// ---------- look inside the clipboard ----------
async function viewClipboard() {
  const pill = $("clipPill"), info = $("clipInfo");
  const out = (ok, head, lines) => { pill.className = "pill " + (ok ? "on" : "off"); pill.textContent = (ok ? "✔ " : "✖ ") + head; info.textContent = lines.join("\n"); info.hidden = !lines.length; };
  try {
    const items = await navigator.clipboard.read();
    if (!items.length) return out(false, "The clipboard is EMPTY: the copy did not put anything on it", []);
    const lines = []; let clean = true, any = false;
    for (const it of items) {
      for (const type of it.types) {
        any = true;
        const blob = await it.getType(type);
        if (type === "text/plain") {
          const t = await blob.text();
          const r = CC.cleanText(t, S);
          lines.push(`TEXT, ${t.length} characters: “${t.slice(0, 70).replace(/\n/g, "⏎")}${t.length > 70 ? "…" : ""}”`);
          if (r.changed) { clean = false; lines.push("   ✖ hidden extras: " + CC.summary(r.report).replace("removed ", "")); }
          else lines.push("   ✔ no hidden characters or tracking");
        } else if (type === "text/html") {
          const v = CC.verifyHtml(await blob.text());
          if (v.ok) lines.push("FORMATTING (HTML): simple structure + embedded images\n   ✔ no styles, classes, tracking or remote links");
          else { clean = false; lines.push("FORMATTING (HTML) is on the clipboard\n   ✖ not clean: " + v.bad.slice(0, 4).join(", ")); }
        } else if (type.startsWith("image/")) {
          const u8 = new Uint8Array(await blob.arrayBuffer());
          const bmp = await createImageBitmap(blob).catch(() => null);
          const ok = type === "image/png" && CC.verifyPng(u8);
          if (!ok) clean = false;
          lines.push(`IMAGE ${type}${bmp ? ", " + bmp.width + "×" + bmp.height : ""}, ${Math.round(u8.length / 1024)} KB\n   ${ok ? "✔ pixels only, no metadata" : "✖ may contain extra data"}`);
        } else lines.push("OTHER: " + type);
      }
    }
    if (!any) return out(false, "The clipboard is EMPTY", []);
    out(clean, clean ? "Clipboard is CLEAN. Safe to paste" : "Clipboard is NOT clean (see below)", lines);
  } catch (e) { out(false, "Could not read the clipboard: " + e.message, []); }
}
$("checkClip").addEventListener("click", viewClipboard);
viewClipboard();
