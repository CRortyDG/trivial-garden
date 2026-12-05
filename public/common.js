// Small helpers shared by the pages.
export const $ = (sel, root = document) => root.querySelector(sel);
export const esc = (s) => String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]);

export const partyId = () => (location.pathname.match(/^\/p\/([a-z0-9]{6})/) || [])[1] || "";

// Server clock minus this device's clock, so every screen's timer agrees.
export const clock = { offset: 0, now: () => Date.now() + clock.offset };

// Seconds shown by a timer: counting down from t.seconds, or up when seconds is 0.
export function timerValue(t) {
  if (!t) return null;
  const end = t.pausedAt || clock.now();
  const gone = Math.max(0, (end - t.startAt) / 1000);
  return t.seconds ? Math.max(0, t.seconds - gone) : gone;
}
export const fmtTime = (sec, up = false) => {
  const s = up ? Math.floor(sec) : Math.ceil(sec - 1e-6);
  return Math.floor(s / 60) + ":" + String(s % 60).padStart(2, "0");
};

// Poll the party. Calls onState(state) whenever it changes. Keeps going through hiccups.
export function follow(id, onState, every = 1500) {
  let rev = null;
  let stopped = false;
  let fails = 0;
  async function tick() {
    if (stopped) return;
    try {
      const sent = Date.now();
      const r = await fetch(`/api/p/${id}/state${rev === null ? "" : "?rev=" + rev}`, { cache: "no-store" });
      const srv = Number(r.headers.get("x-now"));
      if (srv) clock.offset = srv - (sent + Date.now()) / 2;
      if (r.status === 200) {
        const s = await r.json();
        rev = s.rev;
        onState(s);
      } else if (r.status === 404) {
        onState(null);
      }
      fails = 0;
    } catch {
      fails++;
    }
    setTimeout(tick, document.hidden ? 5000 : Math.min(every * (1 + fails), 10000));
  }
  tick();
  return {
    stop: () => { stopped = true; },
    bump: (s) => { if (s && (rev === null || s.rev > rev)) { rev = s.rev; onState(s); } },
  };
}

export function toast(msg, err = false) {
  let t = document.getElementById("toast");
  if (!t) {
    t = document.createElement("div");
    t.id = "toast";
    document.body.appendChild(t);
  }
  t.className = "toast" + (err ? " err" : "");
  t.textContent = msg;
  t.hidden = false;
  clearTimeout(t._h);
  t._h = setTimeout(() => (t.hidden = true), err ? 4000 : 2200);
}

const PIPS = { 1: [4], 2: [0, 8], 3: [0, 4, 8], 4: [0, 2, 6, 8], 5: [0, 2, 4, 6, 8], 6: [0, 2, 3, 5, 6, 8] };

export function dieHTML(value, sides = 6, extra = "") {
  if (sides === 6 && PIPS[value]) {
    const on = new Set(PIPS[value]);
    return `<div class="die ${extra}">${Array.from({ length: 9 }, (_, i) => `<i class="${on.has(i) ? "on" : ""}"></i>`).join("")}</div>`;
  }
  return `<div class="die num ${extra}">${esc(value)}</div>`;
}

export function copy(text) {
  if (navigator.clipboard && window.isSecureContext) return navigator.clipboard.writeText(text).then(() => true, () => false);
  const ta = document.createElement("textarea");
  ta.value = text;
  document.body.appendChild(ta);
  ta.select();
  let ok = false;
  try { ok = document.execCommand("copy"); } catch {}
  ta.remove();
  return Promise.resolve(ok);
}

export const MEDAL = { 1: "1st", 2: "2nd", 3: "3rd" };

// QR code as an SVG string (dark modules on white, quiet zone of 2).
export async function qrSVG(text) {
  const { default: qrcode } = await import("/vendor/qrcode.mjs");
  const qr = qrcode(0, "M");
  qr.addData(text);
  qr.make();
  const n = qr.getModuleCount();
  let d = "";
  for (let r = 0; r < n; r++) for (let c = 0; c < n; c++) if (qr.isDark(r, c)) d += `M${c + 2} ${r + 2}h1v1h-1z`;
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${n + 4} ${n + 4}" shape-rendering="crispEdges" role="img" aria-label="QR code"><rect width="100%" height="100%" fill="#fff"/><path d="${d}" fill="#1d2a22"/></svg>`;
}
