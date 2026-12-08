// Clean Copy – shared cleaning logic (used by the page script, the service worker and the popup)
const CC = (() => {
  const DEFAULTS = {
    invisible: true,      // remove zero-width / hidden / tag characters
    oddSpaces: true,      // non-breaking & exotic spaces -> normal space
    aggressive: false,    // also remove direction marks (don't use for Arabic/Hebrew text)
    tidy: false,          // trim line ends, collapse blank lines
    stripTracking: true,  // remove tracking parameters / unwrap redirect links in URLs
    autoCopy: true,       // make every Ctrl+C plain & clean
    blockHooks: true,     // (auto copy) stop sites from adding "Read more at…" etc.
    cleanPaste: true,     // clean text when pasting into text fields
    excludeSites: "docs.google.com,sheets.google.com,slides.google.com,figma.com",
    toast: true,
    warnNormal: true      // red warning when you copy normally (not clean)
  };

  // ---------- URLs ----------
  const TRACK_GENERIC = new Set(["fbclid", "gclid", "gbraid", "wbraid", "dclid", "msclkid", "yclid", "twclid", "ttclid", "igshid", "mc_cid", "mc_eid",
    "_hsenc", "_hsmi", "mkt_tok", "srsltid", "li_fat_id", "_ga", "_gl", "gclsrc", "vero_id", "s_cid", "oly_enc_id", "oly_anon_id", "ref_src", "ref_url", "trkid", "trkinfo"]);
  const HOST_RULES = [
    [/(^|\.)youtube\.com$|(^|\.)youtu\.be$/, ["si", "feature", "pp"]],
    [/(^|\.)spotify\.com$/, ["si"]],
    [/(^|\.)google\.[a-z.]+$/, ["ved", "ei", "sxsrf", "uact", "gs_lcp", "sclient", "oq", "gs_ssp", "gws_rd", "rlz", "sca_esv"]],
    [/(^|\.)amazon\.[a-z.]+$/, ["ref", "ref_", "tag", "qid", "sr", "crid", "sprefix", "content-id", "linkCode", "linkId", "camp", "creative", "creativeASIN", "ascsubtag", "dib", "dib_tag", "th", "psc"]],
    [/(^|\.)aliexpress\.[a-z.]+$/, ["spm", "scm", "pvid", "algo_pvid", "algo_exp_id", "sk", "gps-id", "aff_fcid", "aff_fsk", "aff_platform", "aff_trace_key", "terminal_id"]],
    [/(^|\.)flipkart\.com$/, ["otracker", "otracker1", "srno", "fm", "iid", "ssid", "qH", "affid", "affExtParam1", "affExtParam2", "cmpid", "lid", "marketplace"]],
    [/(^|\.)instagram\.com$/, ["igsh"]],
    [/(^|\.)twitter\.com$|(^|\.)x\.com$/, ["s", "t", "ref_src"]],
    [/(^|\.)linkedin\.com$/, ["trk", "trackingId", "midToken", "midSig", "eid", "otpToken"]]
  ];
  const REDIRECTS = [
    [/(^|\.)google\.[a-z.]+$/, /^\/url$/, ["q", "url"]],
    [/(^|\.)facebook\.com$/, /^\/l\.php$/, ["u"]],
    [/^l\.instagram\.com$/, /./, ["u"]],
    [/(^|\.)youtube\.com$/, /^\/redirect$/, ["q"]],
    [/(^|\.)linkedin\.com$/, /^\/safety\/go/, ["url"]],
    [/(^|\.)duckduckgo\.com$/, /^\/l\//, ["uddg"]],
    [/^out\.reddit\.com$/, /./, ["url"]],
    [/(^|\.)steamcommunity\.com$/, /^\/linkfilter/, ["u", "url"]]
  ];

  function cleanUrl(input, depth = 0) {
    let u;
    try { u = new URL(input); } catch { return { url: input, removed: [], redirect: false }; }
    if (!/^https?:$/.test(u.protocol)) return { url: input, removed: [], redirect: false };
    const removed = []; let redirect = false;

    for (const [hostRe, pathRe, params] of REDIRECTS) {
      if (hostRe.test(u.hostname) && pathRe.test(u.pathname)) {
        for (const p of params) {
          const target = u.searchParams.get(p);
          if (target && /^https?:\/\//i.test(target) && depth < 3) {
            const inner = cleanUrl(target, depth + 1);
            return { url: inner.url, removed: inner.removed, redirect: true };
          }
        }
      }
    }
    const extra = new Set();
    for (const [hostRe, list] of HOST_RULES) if (hostRe.test(u.hostname)) list.forEach((p) => extra.add(p));
    for (const key of [...u.searchParams.keys()]) {
      const lk = key.toLowerCase();
      if (lk.startsWith("utm_") || lk.startsWith("pf_rd_") || lk.startsWith("pd_rd_") || lk.startsWith("aff_") && /aliexpress/.test(u.hostname) ||
          TRACK_GENERIC.has(lk) || extra.has(key)) {
        if (!removed.includes(key)) removed.push(key);
        u.searchParams.delete(key);
      }
    }
    // Amazon: /Some-Title/dp/ASIN/ref=xyz  ->  /dp/ASIN
    if (/(^|\.)amazon\.[a-z.]+$/.test(u.hostname)) {
      const m = /\/(?:dp|gp\/product)\/([A-Z0-9]{10})/.exec(u.pathname);
      if (m) { const np = "/dp/" + m[1]; if (np !== u.pathname) { u.pathname = np; removed.push("path-tracking"); } }
    }
    if (u.hash.includes(":~:text=")) { u.hash = ""; removed.push("text-fragment"); }
    if (!removed.length) return { url: input, removed, redirect };
    return { url: u.toString(), removed, redirect };
  }

  // ---------- text ----------
  const RE_INVISIBLE = /[\u00AD\u034F\u180E\u200B\u2060-\u2064\uFEFF]|[\u{E0000}-\u{E007F}]|[\u{E0100}-\u{E01EF}]/gu;
  const RE_DIRECTION = /[\u200E\u200F\u202A-\u202E\u2066-\u2069]/g;
  const RE_SPACES = /[\u00A0\u2000-\u200A\u202F\u205F]/g;
  const RE_URL = /https?:\/\/[^\s<>"'`]+/gi;

  function trimUrlTail(m) {
    let tail = "";
    for (;;) {
      const c = m[m.length - 1];
      if (!c) break;
      if (".,;:!?'\"".includes(c)) { tail = c + tail; m = m.slice(0, -1); continue; }
      if (")]}".includes(c)) {
        const open = c === ")" ? "(" : c === "]" ? "[" : "{";
        if (m.split(open).length < m.split(c).length) { tail = c + tail; m = m.slice(0, -1); continue; }
      }
      break;
    }
    return [m, tail];
  }

  function cleanText(text, opts) {
    const o = { ...DEFAULTS, ...opts };
    const rep = { invisible: 0, spaces: 0, urls: 0, params: 0, redirects: 0 };
    let t = String(text ?? "").replace(/\r\n?/g, "\n");
    if (o.invisible) t = t.replace(RE_INVISIBLE, () => { rep.invisible++; return ""; });
    if (o.invisible && o.aggressive) t = t.replace(RE_DIRECTION, () => { rep.invisible++; return ""; });
    if (o.oddSpaces) t = t.replace(RE_SPACES, () => { rep.spaces++; return " "; });
    if (o.stripTracking) {
      t = t.replace(RE_URL, (raw) => {
        const [m, tail] = trimUrlTail(raw);
        const r = cleanUrl(m);
        if (r.url !== m) { rep.urls++; rep.params += r.removed.length; if (r.redirect) rep.redirects++; }
        return r.url + tail;
      });
    }
    if (o.tidy) t = t.split("\n").map((l) => l.replace(/[ \t]+$/g, "")).join("\n").replace(/\n{3,}/g, "\n\n").trim();
    return { text: t, report: rep, changed: t !== String(text ?? "") };
  }

  function summary(rep) {
    const p = [];
    if (rep.invisible) p.push(`${rep.invisible} hidden character${rep.invisible > 1 ? "s" : ""}`);
    if (rep.spaces) p.push(`${rep.spaces} odd space${rep.spaces > 1 ? "s" : ""}`);
    if (rep.params) p.push(`${rep.params} tracking parameter${rep.params > 1 ? "s" : ""}`);
    if (rep.redirects) p.push(`${rep.redirects} redirect link${rep.redirects > 1 ? "s" : ""}`);
    return p.length ? "removed " + p.join(", ") : "nothing hidden found";
  }

  // Show invisible characters so you can SEE them (for the popup's inspector)
  function reveal(text) {
    return String(text).replace(new RegExp(RE_INVISIBLE.source + "|" + RE_DIRECTION.source + "|" + RE_SPACES.source, "gu"),
      (c) => `⟦U+${c.codePointAt(0).toString(16).toUpperCase().padStart(4, "0")}⟧`);
  }

  // ---------- images ----------
  const u32be = (b, o) => ((b[o] << 24) | (b[o + 1] << 16) | (b[o + 2] << 8) | b[o + 3]) >>> 0;
  const PNG_KEEP = new Set(["IHDR", "PLTE", "tRNS", "IDAT", "IEND"]);
  function pngStrip(b) {
    if (b[0] !== 0x89 || b[1] !== 0x50) return null;
    let o = 8; const parts = [b.subarray(0, 8)], removed = [];
    while (o + 12 <= b.length) {
      const len = u32be(b, o), type = String.fromCharCode(b[o + 4], b[o + 5], b[o + 6], b[o + 7]), end = o + 12 + len;
      if (end > b.length) return null;
      if (PNG_KEEP.has(type)) parts.push(b.subarray(o, end)); else removed.push(type);
      o = end; if (type === "IEND") break;
    }
    const out = new Uint8Array(parts.reduce((n, p) => n + p.length, 0));
    let p = 0; for (const x of parts) { out.set(x, p); p += x.length; }
    return { data: out, removed };
  }
  // Decode -> redraw pixels only -> fresh PNG -> drop any leftover chunks
  async function cleanImageToPng(blob) {
    const bmp = await createImageBitmap(blob);
    const c = new OffscreenCanvas(bmp.width, bmp.height);
    c.getContext("2d").drawImage(bmp, 0, 0);
    const width = bmp.width, height = bmp.height;
    bmp.close();
    const raw = new Uint8Array(await (await c.convertToBlob({ type: "image/png" })).arrayBuffer());
    const s = pngStrip(raw);
    return { data: s ? s.data : raw, removed: s ? s.removed : [], width, height };
  }

  // Independent safety checks on what we are about to put on the clipboard
  const verifyText = (text, opts) => !cleanText(text, opts).changed;
  const verifyPng = (u8) => { const s = pngStrip(u8); return !!s && s.removed.length === 0; };

  // Is this clipboard HTML free of styles, classes, ids, scripts, remote images and tracked links?
  function verifyHtml(html) {
    try {
      const doc = new DOMParser().parseFromString(html, "text/html");
      const bad = [];
      for (const el of doc.body.querySelectorAll("*")) {
        const tag = el.tagName.toUpperCase();
        if (/^(SCRIPT|STYLE|IFRAME|OBJECT|EMBED|LINK|META|SVG)$/.test(tag)) bad.push(tag.toLowerCase());
        for (const a of el.attributes) if (!["href", "src", "alt", "colspan", "rowspan"].includes(a.name)) bad.push("attribute " + a.name);
        if (tag === "IMG" && !/^data:image\/png;base64,/.test(el.getAttribute("src") || "")) bad.push("linked image");
        if (tag === "A") { const h = el.getAttribute("href") || ""; if (!/^https?:/i.test(h) || cleanUrl(h).removed.length) bad.push("tracked link"); }
      }
      return { ok: bad.length === 0, bad: [...new Set(bad)] };
    } catch { return { ok: false, bad: ["unreadable"] }; }
  }

  return { DEFAULTS, cleanUrl, cleanText, summary, reveal, cleanImageToPng, verifyText, verifyPng, verifyHtml };
})();
if (typeof module !== "undefined") module.exports = CC;
