// Clean WebP Saver – fetch, decode, re-encode as WebP, verify no metadata chunks remain
const MAX_WEBP_SIDE = 16383;
const SVG_TARGET = 2048; // vectors are rasterised so the long side is this many px

const blobs = new Map(); // converted images waiting to be written/downloaded

chrome.runtime.onMessage.addListener((msg, _sender, send) => {
  if (msg?.target !== "offscreen") return;
  if (msg.type === "CONVERT") {
    convert(msg).then(send, (e) => send({ ok: false, error: String(e?.message || e) }));
    return true;
  }
  if (msg.type === "WRITE") {
    writeToFolder(msg.blobId, msg.path).then(send, (e) => send({ ok: false, reason: "error", error: String(e?.message || e) }));
    return true;
  }
});

// Save straight into the folder the user picked (no download dialog at all).
async function writeToFolder(blobId, relPath) {
  const blob = blobs.get(blobId);
  if (!blob) return { ok: false, reason: "expired" };
  const dir = await idbGet("dir");
  if (!dir) return { ok: false, reason: "nofolder" };
  let perm;
  try { perm = await dir.queryPermission({ mode: "readwrite" }); } catch { return { ok: false, reason: "error" }; }
  if (perm !== "granted") return { ok: false, reason: "permission", folder: dir.name };
  const parts = String(relPath).split("/").filter(Boolean);
  let name = parts.pop() || "image.webp";
  let cur = dir;
  for (const p of parts) cur = await cur.getDirectoryHandle(p, { create: true });
  name = await uniqueName(cur, name);
  const fh = await cur.getFileHandle(name, { create: true });
  const w = await fh.createWritable();
  await w.write(blob);
  await w.close();
  return { ok: true, folder: dir.name, path: (parts.length ? parts.join("/") + "/" : "") + name };
}

async function uniqueName(dir, name) {
  const dot = name.lastIndexOf(".");
  const base = dot > 0 ? name.slice(0, dot) : name, ext = dot > 0 ? name.slice(dot) : "";
  let candidate = name;
  for (let i = 1; i < 1000; i++) {
    try { await dir.getFileHandle(candidate); } catch (e) { if (e?.name === "NotFoundError") return candidate; throw e; }
    candidate = `${base} (${i})${ext}`;
  }
  return candidate;
}

async function fetchBlob(url, allowCookies = true) {
  try {
    const r = await fetch(url, { credentials: "omit", cache: "force-cache" });
    if (r.ok) return await r.blob();
  } catch { /* retry below */ }
  if (!allowCookies) throw new Error("Download blocked: " + url.slice(0, 80));
  const r2 = await fetch(url, { credentials: "include", cache: "force-cache" });
  if (!r2.ok) throw new Error(r2.status + " " + url.slice(0, 80));
  return await r2.blob();
}

async function loadImage(url, cookiesOk = true) {
  let blob = await fetchBlob(url, cookiesOk);
  const isSvg = /svg/i.test(blob.type) || /\.svg(\?|#|$)/i.test(url) || /^data:image\/svg/i.test(url);
  if (!isSvg) {
    try {
      const bmp = await createImageBitmap(blob);
      return { source: bmp, width: bmp.width, height: bmp.height, close: () => bmp.close() };
    } catch { /* fall through to <img> */ }
  } else {
    blob = new Blob([blob], { type: "image/svg+xml" });
  }
  const objUrl = URL.createObjectURL(blob);
  const img = new Image();
  img.src = objUrl;
  try { await img.decode(); } catch (e) { URL.revokeObjectURL(objUrl); throw new Error("Unsupported image format"); }
  let w = img.naturalWidth || 1024, h = img.naturalHeight || 1024;
  if (isSvg) { const s = SVG_TARGET / Math.max(w, h); w = Math.round(w * s); h = Math.round(h * s); }
  return { source: img, width: w, height: h, close: () => URL.revokeObjectURL(objUrl) };
}

async function convert({ candidates, settings }) {
  let best = null;
  const errors = [];
  for (const url of candidates) {
    try {
      const img = await loadImage(url, settings.sendCookies !== false);
      if (!best || img.width * img.height > best.width * best.height) { best?.close(); best = { ...img, url }; }
      else img.close();
      if (!settings.autoPick) break;
    } catch (e) { errors.push(e.message); }
  }
  if (!best) throw new Error("Could not load image (" + (errors[0] || "unknown") + ")");

  let outW = best.width, outH = best.height;
  const cap = Math.min(settings.maxDim > 0 ? settings.maxDim : Infinity, MAX_WEBP_SIDE);
  if (Math.max(outW, outH) > cap) {
    const s = cap / Math.max(outW, outH);
    outW = Math.max(1, Math.round(outW * s));
    outH = Math.max(1, Math.round(outH * s));
  }

  // A canvas only holds pixels -> EXIF / XMP / IPTC / GPS / ICC / comments cannot survive.
  const canvas = new OffscreenCanvas(outW, outH);
  const ctx = canvas.getContext("2d");
  ctx.imageSmoothingEnabled = true;
  ctx.imageSmoothingQuality = "high";
  ctx.drawImage(best.source, 0, 0, outW, outH);
  best.close();

  const quality = { lossless: 1, high: 0.95, balanced: 0.85 }[settings.quality] ?? 1;
  const encoded = await canvas.convertToBlob({ type: "image/webp", quality });
  if (encoded.type !== "image/webp") throw new Error("This browser could not encode WebP");

  const { blob, removed } = await stripWebpMetadata(encoded); // belt and braces
  const objectUrl = URL.createObjectURL(blob);
  const blobId = crypto.randomUUID();
  blobs.set(blobId, blob);
  setTimeout(() => { URL.revokeObjectURL(objectUrl); blobs.delete(blobId); }, 180000);
  return { ok: true, objectUrl, blobId, width: outW, height: outH, bytes: blob.size, srcUsed: best.url, removed };
}

// Removes EXIF / XMP / ICCP chunks if any exist, fixing RIFF size and VP8X flags.
async function stripWebpMetadata(blob) {
  const buf = new Uint8Array(await blob.arrayBuffer());
  const dv = new DataView(buf.buffer);
  const tag = (a, o) => String.fromCharCode(a[o], a[o + 1], a[o + 2], a[o + 3]);
  if (buf.length < 12 || tag(buf, 0) !== "RIFF" || tag(buf, 8) !== "WEBP") return { blob, removed: [] };
  const BAD = new Set(["EXIF", "XMP ", "ICCP"]);
  const keep = [], removed = [];
  let o = 12;
  while (o + 8 <= buf.length) {
    const id = tag(buf, o);
    const size = dv.getUint32(o + 4, true);
    const total = 8 + size + (size & 1);
    if (BAD.has(id)) removed.push(id);
    else keep.push(buf.subarray(o, Math.min(o + total, buf.length)));
    o += total;
  }
  if (!removed.length) return { blob, removed };
  const bodyLen = 4 + keep.reduce((n, c) => n + c.length, 0);
  const out = new Uint8Array(8 + bodyLen);
  out.set(buf.subarray(0, 4), 0);
  new DataView(out.buffer).setUint32(4, bodyLen, true);
  out.set(buf.subarray(8, 12), 8);
  let p = 12;
  for (const c of keep) { out.set(c, p); p += c.length; }
  if (tag(out, 12) === "VP8X") out[20] &= ~(0x20 | 0x08 | 0x04);
  return { blob: new Blob([out], { type: "image/webp" }), removed };
}
