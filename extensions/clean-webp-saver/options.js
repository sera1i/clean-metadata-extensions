const D = { quality: "lossless", maxDim: 0, autoPick: true, askWhere: false, subfolder: "", template: "{name}", toast: true, sendCookies: true, numbering: true, numberPrefix: "image" };
const $ = (id) => document.getElementById(id);

(async () => {
  const s = await chrome.storage.sync.get(D);
  $("quality").value = s.quality; $("maxDim").value = s.maxDim; $("autoPick").checked = s.autoPick;
  $("askWhere").checked = s.askWhere; $("subfolder").value = s.subfolder; $("template").value = s.template;
  $("toast").checked = s.toast; $("sendCookies").checked = s.sendCookies; $("numbering").checked = s.numbering; $("numberPrefix").value = s.numberPrefix;
})();

function save() {
  chrome.storage.sync.set({
    quality: $("quality").value,
    maxDim: Math.max(0, parseInt($("maxDim").value, 10) || 0),
    autoPick: $("autoPick").checked,
    askWhere: $("askWhere").checked,
    subfolder: $("subfolder").value.trim(),
    template: $("template").value.trim() || "{name}",
    toast: $("toast").checked,
    sendCookies: $("sendCookies").checked,
    numbering: $("numbering").checked,
    numberPrefix: $("numberPrefix").value.trim() || "image"
  });
  const st = $("status"); st.style.opacity = 1; setTimeout(() => (st.style.opacity = 0), 1200);
}
document.querySelectorAll("input,select").forEach((el) => el.addEventListener("change", save));

// ---- shortcut status + helper links ----
async function showShortcut() {
  const el = $("shortcutInfo");
  try {
    const cmds = await chrome.commands.getAll();
    const c = cmds.find((x) => x.name === "save-under-cursor");
    if (c && c.shortcut) { el.textContent = "Browser shortcut: " + c.shortcut; el.style.color = "#15803d"; }
    else { el.textContent = "Browser shortcut: NOT SET (click 'Change shortcut')"; el.style.color = "#b91c1c"; }
  } catch { el.textContent = ""; }
}
showShortcut();
$("openShortcuts").addEventListener("click", () => chrome.tabs.create({ url: "chrome://extensions/shortcuts" }).catch(() => {}));
$("openDl").addEventListener("click", (e) => { e.preventDefault(); chrome.tabs.create({ url: "chrome://settings/downloads" }).catch(() => {}); });

// ---- save-folder picker (runs only on the full settings page; popups close when a file dialog opens) ----
const inPopup = location.pathname.endsWith("popup.html");
async function refreshFolder() {
  const el = $("folderInfo");
  try {
    const h = await idbGet("dir");
    if (!h) { el.textContent = "No folder chosen: saving to your Downloads folder."; el.style.color = ""; return; }
    const perm = await h.queryPermission({ mode: "readwrite" });
    el.textContent = perm === "granted" ? `📁 ${h.name} (ready)` : `📁 ${h.name}: click "Re-allow folder"`;
    el.style.color = perm === "granted" ? "#15803d" : "#b45309";
  } catch { el.textContent = ""; }
}
refreshFolder();
$("chooseFolder").addEventListener("click", async () => {
  if (inPopup) { chrome.runtime.openOptionsPage(); return; }
  try {
    await chrome.runtime.sendMessage({ type: "ENSURE_OFFSCREEN" });
    const h = await showDirectoryPicker({ id: "cws-save", mode: "readwrite", startIn: "downloads" });
    await idbSet("dir", h);
    if ((await h.queryPermission({ mode: "readwrite" })) !== "granted") await h.requestPermission({ mode: "readwrite" });
  } catch (e) { if (e?.name !== "AbortError") alert("Could not use that folder: " + e.message); }
  refreshFolder();
});
$("reallow").addEventListener("click", async () => {
  if (inPopup) { chrome.runtime.openOptionsPage(); return; }
  try {
    const h = await idbGet("dir");
    if (h) { await chrome.runtime.sendMessage({ type: "ENSURE_OFFSCREEN" }); await h.requestPermission({ mode: "readwrite" }); }
  } catch {}
  refreshFolder();
});
$("clearFolder").addEventListener("click", async () => { await idbDel("dir"); refreshFolder(); });
