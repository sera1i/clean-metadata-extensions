// Clean WebP Saver – finds the best image under the cursor
(() => {
  if (window.__cwsLoaded) return;
  window.__cwsLoaded = true;

  let pos = null, ctxPos = null, lastHover = 0;

  addEventListener("mousemove", (e) => {
    pos = { x: e.clientX, y: e.clientY };
    const n = Date.now();
    if (n - lastHover > 400) {
      lastHover = n;
      try { chrome.runtime.sendMessage({ type: "HOVER" }).catch(() => {}); } catch {}
    }
  }, { capture: true, passive: true });

  // Backup hotkey handled inside the page (uses the physical S key, so it also works on Hindi/Bengali layouts)
  addEventListener("keydown", (e) => {
    if (e.altKey && e.shiftKey && !e.ctrlKey && !e.metaKey && e.code === "KeyS" && !e.repeat) {
      try { chrome.runtime.sendMessage({ type: "HOTKEY" }).catch(() => {}); } catch {}
    }
  }, true);

  addEventListener("contextmenu", (e) => { ctxPos = { x: e.clientX, y: e.clientY }; }, true);

  const IMG_EXT = /\.(jpe?g|png|webp|gif|avif|bmp|svg|tiff?)(\?|#|$)/i;
  const DATA_ATTRS = ["data-zoom-image", "data-large-image", "data-large_image", "data-full", "data-full-src",
    "data-hires", "data-original", "data-src", "data-lazy-src", "data-lazy", "data-image", "data-img", "data-url"];
  const SRCSET_ATTRS = ["srcset", "data-srcset", "data-lazy-srcset"];

  function parseSrcset(str) {
    const out = [], s = str.trim();
    let i = 0;
    while (i < s.length) {
      while (i < s.length && /[\s,]/.test(s[i])) i++;
      let j = i;
      while (j < s.length && !/\s/.test(s[j])) j++;
      let url = s.slice(i, j); i = j;
      let desc = "";
      if (/,$/.test(url)) url = url.replace(/,+$/, "");
      else { let k = i; while (k < s.length && s[k] !== ",") k++; desc = s.slice(i, k).trim(); i = k; }
      if (url) out.push({ url, desc });
    }
    return out;
  }
  function largest(items) {
    let best = null, bestScore = -1;
    for (const { url, desc } of items) {
      let score = 1;
      const n = parseFloat(desc);
      if (!isNaN(n)) score = /w$/i.test(desc) ? n : /x$/i.test(desc) ? n * 1000 : 1;
      if (score > bestScore) { bestScore = score; best = url; }
    }
    return best;
  }

  function candidatesFor(el) {
    const out = [];
    const tag = el.tagName;
    if (tag === "IMG") {
      const a = el.closest("a[href]");
      if (a && IMG_EXT.test(a.getAttribute("href") || "")) out.push(a.href);
      for (const at of SRCSET_ATTRS) {
        const v = el.getAttribute(at);
        if (v) { const b = largest(parseSrcset(v)); if (b) out.push(b); }
      }
      const pic = el.closest("picture");
      if (pic) for (const s of pic.querySelectorAll("source")) {
        const v = s.getAttribute("srcset") || s.getAttribute("data-srcset");
        if (v) { const b = largest(parseSrcset(v)); if (b) out.push(b); }
      }
      for (const at of DATA_ATTRS) {
        const v = (el.getAttribute(at) || "").trim();
        if (v && !/\s/.test(v) && !/^data:/i.test(v)) out.push(v);
      }
      out.push(el.currentSrc, el.src);
    } else if (tag === "VIDEO") {
      if (el.poster) out.push(el.poster);
    } else if (tag === "CANVAS") {
      try { out.push(el.toDataURL("image/png")); } catch {}
    } else if (tag === "INPUT" && el.type === "image") {
      out.push(el.src);
    }
    try {
      const bg = getComputedStyle(el).backgroundImage;
      if (bg && bg !== "none") for (const m of bg.matchAll(/url\((['"]?)(.*?)\1\)/g)) out.push(m[2]);
    } catch {}
    return out.filter(Boolean);
  }

  function svgFor(el) {
    const svg = el.closest && el.closest("svg");
    if (!svg) return null;
    try {
      const c = svg.cloneNode(true);
      if (!c.getAttribute("xmlns")) c.setAttribute("xmlns", "http://www.w3.org/2000/svg");
      const r = svg.getBoundingClientRect();
      if (!c.getAttribute("width") && r.width) c.setAttribute("width", Math.round(r.width));
      if (!c.getAttribute("height") && r.height) c.setAttribute("height", Math.round(r.height));
      return "data:image/svg+xml;charset=utf-8," + encodeURIComponent(new XMLSerializer().serializeToString(c));
    } catch { return null; }
  }

  // Elements under the point, topmost first, including shadow DOM (sees through transparent overlays)
  function stackAt(x, y) {
    const res = [], seenEl = new Set(), seenRoot = new Set();
    const walk = (root) => {
      if (seenRoot.has(root)) return;
      seenRoot.add(root);
      for (const el of root.elementsFromPoint(x, y)) {
        if (el.shadowRoot) walk(el.shadowRoot);
        if (!seenEl.has(el)) { seenEl.add(el); res.push(el); }
      }
    };
    walk(document);
    return res;
  }

  const toAbs = (u) => {
    try { if (!u || u === "about:blank") return null; return /^(data|blob):/i.test(u) ? u : new URL(u, document.baseURI).href; }
    catch { return null; }
  };

  async function blobToData(url) {
    const b = await (await fetch(url)).blob();
    return await new Promise((res, rej) => { const r = new FileReader(); r.onload = () => res(r.result); r.onerror = rej; r.readAsDataURL(b); });
  }

  async function find(useCtx) {
    const p = (useCtx && ctxPos) || pos;
    if (!p) return { candidates: [], pageUrl: location.href, noPointer: true };
    const stack = stackAt(p.x, p.y).filter((el) => el !== document.documentElement && el !== document.body);
    let cands = [];
    for (const el of stack) { const c = candidatesFor(el); if (c.length) { cands = c; break; } }
    if (!cands.length) for (const el of stack) { const s = svgFor(el); if (s) { cands = [s]; break; } }
    cands = [...new Set(cands.map(toAbs).filter(Boolean))].slice(0, 6);
    const resolved = [];
    for (const u of cands) {
      if (u.startsWith("blob:")) { try { resolved.push(await blobToData(u)); } catch {} }
      else resolved.push(u);
    }
    return { candidates: resolved, pageUrl: location.href };
  }

  function toast(text, kind) {
    document.getElementById("__cws_toast")?.remove();
    const host = document.createElement("div");
    host.id = "__cws_toast";
    host.style.cssText = "all:initial;position:fixed;right:16px;bottom:16px;z-index:2147483647;pointer-events:none;";
    const root = host.attachShadow({ mode: "closed" });
    const box = document.createElement("div");
    const colors = { ok: "#15803d", warn: "#b45309", err: "#b91c1c" };
    box.textContent = text;
    box.style.cssText = `font:13px/1.4 system-ui,sans-serif;color:#fff;padding:10px 14px;border-radius:10px;max-width:340px;box-shadow:0 6px 24px rgba(0,0,0,.35);background:${colors[kind] || colors.ok}`;
    root.appendChild(box);
    document.documentElement.appendChild(host);
    setTimeout(() => host.remove(), 3500);
  }

  chrome.runtime.onMessage.addListener((msg, _s, send) => {
    if (msg?.type === "FIND_IMAGE") {
      find(!!msg.useContext).then(send, () => send({ candidates: [], pageUrl: location.href }));
      return true;
    }
    if (msg?.type === "TOAST" && window === top) toast(msg.text, msg.kind);
  });
})();
