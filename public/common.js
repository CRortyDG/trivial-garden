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

// Follow the party live. One WebSocket per screen: the party pushes the new state only when
// something changes, and a quiet party costs nothing while sockets sit open (the Durable Object
// hibernates). If the socket drops, fetch the state once, then reconnect with backoff.
export function follow(id, onState) {
  let rev = null;
  let stopped = false;
  let ws = null;
  let attempt = 0;
  let lastHeard = Date.now();
  let retry = null;
  const take = (s) => {
    if (!s) return;
    if (rev !== null && s.rev < rev) return;
    rev = s.rev;
    onState(s);
  };
  const setClock = (srv, sent) => { if (srv) clock.offset = srv - (sent ? (sent + Date.now()) / 2 : Date.now()); };
  async function fetchOnce() {
    try {
      const sent = Date.now();
      const r = await fetch(`/api/p/${id}/state`, { cache: "no-store" });
      setClock(Number(r.headers.get("x-now")), sent);
      if (r.status === 200) take(await r.json());
      else if (r.status === 404) { onState(null); stopped = true; }
    } catch {}
  }
  function open() {
    if (stopped || ws) return;
    const sock = new WebSocket(`${location.protocol === "https:" ? "wss" : "ws"}://${location.host}/api/p/${id}/live`);
    ws = sock;
    sock.onopen = () => { attempt = 0; lastHeard = Date.now(); };
    sock.onmessage = (ev) => {
      lastHeard = Date.now();
      if (ev.data === "pong") return;
      let m;
      try { m = JSON.parse(String(ev.data)); } catch { return; }
      if (m.t === "state") { setClock(Number(m.now)); take(m.s); }
    };
    sock.onclose = async () => {
      if (ws === sock) ws = null;
      if (stopped) return;
      await fetchOnce();
      if (stopped) return;
      clearTimeout(retry);
      retry = setTimeout(open, Math.min(15000, 1000 * 2 ** attempt++) + Math.random() * 500);
    };
  }
  open();
  // Keep-alive: the party answers "ping" without waking up. A socket that went quiet
  // (a phone that slept, dropped Wi-Fi) is replaced.
  setInterval(() => {
    if (!ws || ws.readyState !== WebSocket.OPEN) return;
    if (Date.now() - lastHeard > 75000) { ws.close(); return; }
    try { ws.send("ping"); } catch {}
  }, 25000);
  const wake = () => {
    if (document.hidden || stopped) return;
    if (!ws || ws.readyState >= WebSocket.CLOSING) { clearTimeout(retry); ws = null; attempt = 0; open(); }
  };
  document.addEventListener("visibilitychange", wake);
  window.addEventListener("online", wake);
  return {
    stop: () => { stopped = true; if (ws) ws.close(); },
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
