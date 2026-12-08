// Clean Copy – page script
(() => {
  if (window.__ccLoaded) return;
  window.__ccLoaded = true;

  let S = { ...CC.DEFAULTS };
  chrome.storage.sync.get(CC.DEFAULTS).then((s) => { S = { ...S, ...s }; }).catch(() => {});
  chrome.storage.onChanged.addListener((ch, area) => { if (area === "sync") for (const k in ch) S[k] = ch[k].newValue; });

  let pos = null, ctxPos = null, lastHover = 0;
  addEventListener("mousemove", (e) => {
    pos = { x: e.clientX, y: e.clientY };
    const n = Date.now();
    if (n - lastHover > 400) { lastHover = n; try { chrome.runtime.sendMessage({ type: "HOVER" }).catch(() => {}); } catch {} }
  }, { capture: true, passive: true });
  addEventListener("contextmenu", (e) => { ctxPos = { x: e.clientX, y: e.clientY }; }, true);

  // Backup hotkey (physical C key, so it also works on Hindi/Bengali layouts)
  addEventListener("keydown", (e) => {
    if (e.altKey && e.shiftKey && !e.ctrlKey && !e.metaKey && e.code === "KeyV" && !e.repeat) { e.preventDefault(); pasteClean(); }
    if (e.altKey && e.shiftKey && !e.ctrlKey && !e.metaKey && e.code === "KeyC" && !e.repeat) {
      try { chrome.runtime.sendMessage({ type: "HOTKEY" }).catch(() => {}); } catch {}
    }
  }, true);

  // ---------- helpers ----------
  const excluded = () => {
    const h = location.hostname;
    return String(S.excludeSites || "").split(",").map((x) => x.trim().toLowerCase()).filter(Boolean).some((x) => h === x || h.endsWith("." + x));
  };
  function selectedText() {
    const a = document.activeElement;
    if (a && (a.tagName === "TEXTAREA" || (a.tagName === "INPUT" && /^(text|search|url|tel|email)$/i.test(a.type)))) {
      try { const t = a.value.substring(a.selectionStart, a.selectionEnd); if (t) return t; } catch {}
    }
    return String(getSelection ? getSelection().toString() : "");
  }
  const isEditable = (el) => el && (el.isContentEditable || el.tagName === "TEXTAREA" ||
    (el.tagName === "INPUT" && /^(text|search|url|tel|email|)$/i.test(el.type || "")));
  const isPassword = (el) => el && el.tagName === "INPUT" && el.type === "password";

  // ---------- automatic modes (off by default) ----------
  let ownCopy = false; // our own fallback copy must not trigger the warnings below
  function show(ok, title, text) {
    try { chrome.runtime.sendMessage({ type: "FLASH", ok }).catch(() => {}); } catch {}
    if (window === top) toast({ ok, title, text });
    else { try { chrome.runtime.sendMessage({ type: "TOAST_REQ", ok, title, text }).catch(() => {}); } catch {} }
  }

  // Pictures that are part of the current selection (so "select text + image, Ctrl+C" works)
  function selectedImageEls() {
    const out = [];
    try {
      const sel = getSelection();
      if (!sel || sel.rangeCount === 0 || sel.isCollapsed) return out;
      for (let i = 0; i < sel.rangeCount; i++) {
        const r = sel.getRangeAt(i);
        const root = r.commonAncestorContainer.nodeType === 1 ? r.commonAncestorContainer : r.commonAncestorContainer.parentElement;
        if (!root) continue;
        const imgs = root.tagName === "IMG" ? [root] : [...root.querySelectorAll("img")];
        for (const img of imgs) if (sel.containsNode(img, true) && (img.currentSrc || img.src) && !out.includes(img)) out.push(img);
      }
    } catch {}
    return out;
  }
  const selectedImageUrls = () => [...new Set(selectedImageEls().map((i) => i.currentSrc || i.src))];
  const resolveImg = async (u) => {
    u = toAbs(u);
    if (u && u.startsWith("blob:")) { try { return await blobToData(u); } catch { return null; } }
    return u;
  };

  // ----- build a clean, self-contained HTML version of the selection (text + embedded clean pictures) -----
  const DROP = new Set(["SCRIPT", "STYLE", "IFRAME", "OBJECT", "EMBED", "NOSCRIPT", "TEMPLATE", "SVG", "CANVAS", "VIDEO", "AUDIO", "LINK", "META", "INPUT", "BUTTON", "SELECT", "TEXTAREA", "FORM"]);
  const KEEP = new Set(["P", "BR", "B", "STRONG", "I", "EM", "U", "UL", "OL", "LI", "H1", "H2", "H3", "H4", "H5", "H6", "TABLE", "THEAD", "TBODY", "TFOOT", "TR", "TD", "TH", "BLOCKQUOTE", "PRE", "CODE", "DIV", "SUB", "SUP"]);
  const esc = (s) => s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
  function buildCleanHtml(dataUrls) {
    const sel = getSelection(), frag = document.createDocumentFragment();
    for (let i = 0; i < sel.rangeCount; i++) frag.appendChild(sel.getRangeAt(i).cloneContents());
    const imgMap = new Map([...frag.querySelectorAll("img")].map((el, i) => [el, dataUrls[i] || null]));
    const walk = (n) => {
      if (n.nodeType === 3) return esc(CC.cleanText(n.nodeValue, S).text);
      if (n.nodeType !== 1) return "";
      const tag = n.tagName.toUpperCase();
      if (DROP.has(tag)) return "";
      const inner = () => [...n.childNodes].map(walk).join("");
      if (tag === "IMG") { const d = imgMap.get(n); return d ? `<img src="${d}" alt="${esc(CC.cleanText(n.getAttribute("alt") || "", S).text)}">` : ""; }
      if (tag === "A") {
        const h = n.href || "";
        if (!/^https?:/i.test(h)) return inner();
        const u = S.stripTracking ? CC.cleanUrl(h).url : h;
        return `<a href="${esc(u)}">${inner()}</a>`;
      }
      if (tag === "TD" || tag === "TH") {
        const cs = parseInt(n.getAttribute("colspan"), 10), rs = parseInt(n.getAttribute("rowspan"), 10);
        return `<${tag.toLowerCase()}${cs > 1 ? ` colspan="${cs}"` : ""}${rs > 1 ? ` rowspan="${rs}"` : ""}>${inner()}</${tag.toLowerCase()}>`;
      }
      if (tag === "BR") return "<br>";
      if (KEEP.has(tag)) { const l = tag.toLowerCase(); return `<${l}>${inner()}</${l}>`; }
      return inner(); // span, font, custom tags… keep only their content
    };
    return [...frag.childNodes].map(walk).join("");
  }

  // Text + every picture of the selection -> clean text, clean HTML (with embedded clean pictures) and clean PNG on the clipboard
  async function copyRich() {
    const rawText = selectedText();
    const r = rawText ? CC.cleanText(rawText, S) : null;
    const els = selectedImageEls().slice(0, 6);
    const pngs = [];
    for (const el of els) {
      const u = await resolveImg(el.currentSrc || el.src);
      const res = u ? await chrome.runtime.sendMessage({ type: "CLEAN_IMAGE", url: u, pageUrl: location.href }).catch(() => null) : null;
      pngs.push(res && res.png ? res : null);
    }
    const good = pngs.filter(Boolean);
    const failed = els.length - good.length;
    if (!r && !good.length) return show(false, "NOT CLEAN", "The image could not be cleaned, so nothing was copied.");
    const html = buildCleanHtml(pngs.map((p) => (p ? "data:image/png;base64," + p.png : null)));
    const ok = await writeClip({ text: r ? r.text : undefined, html, png: good.length ? good[0].png : undefined });
    if (!ok) return show(false, "NOT COPIED", "The browser blocked clipboard access. Click on the page once and try again.");
    const what = (r ? "text" : "") + (r && good.length ? " + " : "") + (good.length ? `${good.length} image${good.length > 1 ? "s" : ""}` : "");
    if (failed) return show(false, "PARTLY COPIED", `${what} copied clean, but ${failed} image${failed > 1 ? "s" : ""} failed.`);
    show(true, "CLEAN", `${what} copied · no metadata · pastes into rich editors with the picture` + (r ? " · " + CC.summary(r.report) : ""));
  }

  window.addEventListener("copy", (e) => {
    if (ownCopy) return;
    const el = document.activeElement;
    if (isPassword(el)) return;
    const t = selectedText();
    const imgs = selectedImageUrls();
    if (!t && !imgs.length) {
      if (e.isTrusted && S.warnNormal && !excluded()) show(false, "NOTHING COPIED", "Nothing selectable was found. The site may block selecting, or it is an image/PDF/canvas. Try right-click → Copy image (clean).");
      return;
    }

    if (S.autoCopy && !excluded() && e.clipboardData) {
      const r = t ? CC.cleanText(t, S) : null;
      if (t) { e.clipboardData.setData("text/plain", r.text); e.preventDefault(); } // plain text only
      if (S.blockHooks) e.stopImmediatePropagation();
      if (imgs.length) { copyRich(); return; }
      if (S.blockHooks) show(true, "CLEAN", "Plain text only · " + CC.summary(r.report));
      else show(false, "NOT SURE", "Site scripts may still change this copy. Turn on 'stop sites adding text'.");
      return;
    }
    if (S.warnNormal) {
      show(false, "NOT CLEAN", S.autoCopy ? "Auto-clean is skipped on this site. Use Alt+Shift+C." : "Normal copy keeps hidden extras. Press Alt+Shift+C to copy clean.");
    }
  }, true);

  // Insert text into the focused box in a way that works in plain inputs, rich editors and React-style boxes
  function insertClean(el, text) {
    let ok = false;
    try { ok = document.execCommand("insertText", false, text); } catch {}
    if (ok) return true;
    if (el && (el.tagName === "TEXTAREA" || el.tagName === "INPUT")) {
      try {
        el.setRangeText(text, el.selectionStart, el.selectionEnd, "end");
        el.dispatchEvent(new InputEvent("input", { bubbles: true, inputType: "insertFromPaste", data: text }));
        return true;
      } catch {}
    }
    return false;
  }

  async function checkPastedFile(f) {
    try {
      if (f.type === "image/png") {
        const clean = CC.verifyPng(new Uint8Array(await f.arrayBuffer()));
        show(clean, clean ? "CLEAN IMAGE" : "NOT CLEAN IMAGE", clean ? "The pasted image has no metadata." : "The pasted image carries extra data. Use right-click → Copy image (clean).");
      } else if (f.type === "image/jpeg") {
        const head = new Uint8Array(await f.slice(0, 131072).arrayBuffer());
        const txt = new TextDecoder("latin1").decode(head);
        const dirty = txt.includes("Exif\0\0") || txt.includes("http://ns.adobe.com/xap") || txt.includes("Photoshop 3.0");
        show(!dirty, dirty ? "NOT CLEAN IMAGE" : "CLEAN IMAGE", dirty ? "The pasted photo contains EXIF/XMP metadata." : "No EXIF/XMP found in the pasted photo.");
      }
    } catch {}
  }

  let ownPaste = false;
  window.addEventListener("paste", (e) => {
    if (ownPaste) return;
    const el = e.target;
    if (!isEditable(el) || isPassword(el) || !e.clipboardData) return;
    const cd = e.clipboardData;
    const textBox = el.tagName === "TEXTAREA" || el.tagName === "INPUT";
    if (cd.files && cd.files.length && !textBox) { // pictures/files in rich areas: never touched, only checked
      if (S.warnNormal) [...cd.files].forEach(checkPastedFile);
      return;
    }
    const raw = cd.getData("text/plain");
    if (!raw) {
      if (e.isTrusted) {
        const types = [...cd.types];
        show(false, "NOTHING TO PASTE", types.length
          ? "The clipboard holds only: " + types.map((x) => (x === "Files" ? "an image or file" : x)).join(", ") + (textBox ? ". This box accepts text only." : ".")
          : "The clipboard is empty. The copy did not work, so copy again first.");
      }
      return;
    }
    const r = CC.cleanText(raw, S);
    if (S.cleanPaste && !excluded()) {
      if (insertClean(el, r.text)) { // only cancel the normal paste if ours really worked, so you never get an empty paste
        e.preventDefault();
        e.stopImmediatePropagation();
        show(true, "CLEAN PASTE", "Plain text only · " + CC.summary(r.report));
      } else if (S.warnNormal) show(false, "NOT CLEAN PASTE", "This box refused clean paste, so it pasted normally.");
      return;
    }
    if (S.warnNormal) {
      const htmlRaw = cd.getData("text/html");
      const hasHtml = !!htmlRaw && !CC.verifyHtml(htmlRaw).ok;
      if (r.changed || hasHtml) show(false, "NOT CLEAN PASTE", "This paste has hidden extras" + (r.changed ? " (" + CC.summary(r.report).replace("removed ", "") + ")" : "") + (hasHtml ? " and formatting/source info" : "") + ". Turn on clean paste.");
      else show(true, "CLEAN", "Nothing hidden in this text.");
    }
  }, true);

  // Paste-clean on demand (Alt+Shift+V or right-click in a text box)
  async function pasteClean() {
    const target = document.activeElement;
    if (!document.hasFocus() || !isEditable(target)) return false;
    const ta = document.createElement("textarea");
    ta.style.cssText = "position:fixed;opacity:0;top:0;left:0;width:1px;height:1px";
    document.documentElement.appendChild(ta);
    ta.focus();
    let ok = false;
    ownPaste = true; try { ok = document.execCommand("paste"); } catch {} ownPaste = false;
    const raw = ta.value; ta.remove(); target.focus();
    if (!ok || !raw) { show(false, "NOTHING PASTED", "The clipboard has no text, or the browser blocked reading it."); return true; }
    const r = CC.cleanText(raw, S);
    if (insertClean(target, r.text)) show(true, "CLEAN PASTE", "Plain text only · " + CC.summary(r.report));
    else show(false, "NOT PASTED", "This box refused the text.");
    return true;
  }

  // ---------- find the image under the cursor ----------
  function stackAt(x, y) {
    const res = [], seenEl = new Set(), seenRoot = new Set();
    const walk = (root) => {
      if (seenRoot.has(root)) return; seenRoot.add(root);
      for (const el of root.elementsFromPoint(x, y)) {
        if (el.shadowRoot) walk(el.shadowRoot);
        if (!seenEl.has(el)) { seenEl.add(el); res.push(el); }
      }
    };
    walk(document); return res;
  }
  const toAbs = (u) => { try { return !u ? null : /^(data|blob):/i.test(u) ? u : new URL(u, document.baseURI).href; } catch { return null; } };
  async function blobToData(url) {
    const b = await (await fetch(url)).blob();
    return await new Promise((res, rej) => { const r = new FileReader(); r.onload = () => res(r.result); r.onerror = rej; r.readAsDataURL(b); });
  }
  async function findImage(useCtx) {
    const p = (useCtx && ctxPos) || pos;
    if (!p) return { url: null };
    for (const el of stackAt(p.x, p.y)) {
      if (el === document.documentElement || el === document.body) continue;
      let u = null;
      if (el.tagName === "IMG") u = el.currentSrc || el.src;
      else if (el.tagName === "CANVAS") { try { u = el.toDataURL("image/png"); } catch {} }
      else { try { const m = /url\((['"]?)(.*?)\1\)/.exec(getComputedStyle(el).backgroundImage || ""); if (m) u = m[2]; } catch {} }
      u = toAbs(u);
      if (!u) continue;
      if (u.startsWith("blob:")) { try { u = await blobToData(u); } catch { continue; } }
      return { url: u, pageUrl: location.href };
    }
    return { url: null };
  }

  // ---------- write to clipboard ----------
  const b64ToBytes = (b64) => Uint8Array.from(atob(b64), (c) => c.charCodeAt(0));
  async function waitFocus(ms = 1500) {
    const t0 = Date.now();
    while (!document.hasFocus() && Date.now() - t0 < ms) await new Promise((r) => setTimeout(r, 100));
  }
  async function writeClip({ text, png, html }) {
    await waitFocus();
    try {
      if (png) {
        const item = { "image/png": new Blob([b64ToBytes(png)], { type: "image/png" }) };
        if (text) item["text/plain"] = new Blob([text], { type: "text/plain" });
        if (html) item["text/html"] = new Blob([html], { type: "text/html" });
        await navigator.clipboard.write([new ClipboardItem(item)]);
        return true;
      }
      await navigator.clipboard.writeText(text);
      return true;
    } catch (e) {
      if (png) return false;
      if (text == null) return false;
      // fallback for pages that refuse the async clipboard API
      const sel = getSelection(), ranges = [];
      for (let i = 0; i < sel.rangeCount; i++) ranges.push(sel.getRangeAt(i));
      const ta = document.createElement("textarea");
      ta.value = text; ta.style.cssText = "position:fixed;top:0;left:0;opacity:0;pointer-events:none";
      document.documentElement.appendChild(ta); ta.focus(); ta.select();
      let ok = false; ownCopy = true; try { ok = document.execCommand("copy"); } catch {} ownCopy = false;
      ta.remove(); sel.removeAllRanges(); ranges.forEach((r) => sel.addRange(r));
      return ok;
    }
  }

  function toast({ ok, title, text }) {
    if (ok && S.toast === false) return;
    document.getElementById("__cc_toast")?.remove();
    const host = document.createElement("div");
    host.id = "__cc_toast";
    host.dataset.state = ok ? "ok" : "bad"; host.dataset.title = title; host.dataset.text = text || "";
    host.style.cssText = "all:initial;position:fixed;right:16px;bottom:16px;z-index:2147483647;pointer-events:none;";
    const root = host.attachShadow({ mode: "closed" });
    const box = document.createElement("div");
    box.style.cssText = `display:flex;gap:12px;align-items:center;font:13px/1.35 system-ui,sans-serif;color:#fff;padding:12px 16px;border-radius:12px;max-width:360px;box-shadow:0 8px 28px rgba(0,0,0,.4);background:${ok ? "#15803d" : "#b91c1c"}`;
    const sign = document.createElement("div");
    sign.textContent = ok ? "✔" : "✖";
    sign.style.cssText = `flex:none;width:34px;height:34px;border-radius:50%;background:#fff;color:${ok ? "#15803d" : "#b91c1c"};font:700 20px/34px system-ui,sans-serif;text-align:center`;
    const body = document.createElement("div");
    const h = document.createElement("div"); h.textContent = title; h.style.cssText = "font:700 15px/1.2 system-ui,sans-serif;margin-bottom:2px";
    const d = document.createElement("div"); d.textContent = text || "";
    body.append(h, d); box.append(sign, body); root.appendChild(box);
    document.documentElement.appendChild(host);
    setTimeout(() => host.remove(), 4800);
  }

  chrome.runtime.onMessage.addListener((msg, _s, send) => {
    if (msg?.type === "COPY_RICH") { copyRich().then(() => send({ ok: true }), () => send({ ok: false })); return true; }
    if (msg?.type === "PING") { send({ ok: true, autoCopy: !!S.autoCopy, cleanPaste: !!S.cleanPaste, host: location.hostname }); return; }
    if (msg?.type === "PASTE_CLEAN") { pasteClean().then((handled) => send({ handled }), () => send({ handled: false })); return true; }
    if (msg?.type === "GET_SELECTION") {
      (async () => {
        const images = [];
        for (const u of selectedImageUrls().slice(0, 1)) { const r = await resolveImg(u); if (r) images.push(r); }
        send({ text: selectedText(), images, pageUrl: location.href });
      })();
      return true;
    }
    if (msg?.type === "FIND_IMAGE") { findImage(!!msg.useContext).then(send, () => send({ url: null })); return true; }
    if (msg?.type === "WRITE_CLIPBOARD") { writeClip(msg).then((ok) => send({ ok }), () => send({ ok: false })); return true; }
    if (msg?.type === "TOAST" && window === top) toast(msg);
  });
})();
