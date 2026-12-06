import { $, esc, partyId, follow, dieHTML, qrSVG, timerValue, fmtTime, clock } from "/common.js";
import { standings, teamOf, playerName, ordinal } from "/shared.js";

const id = partyId();
if (id) {
  const mf = document.createElement("link");
  mf.rel = "manifest";
  mf.href = `/p/${id}/tv.webmanifest`;
  document.head.appendChild(mf);
}
let S = null;
let mode = null;
let first = true;
const seenFeed = new Set();
let lastDice = 0;
let lastTotals = {};
let overlayTimer = null;

const CODE = id.toUpperCase();
$("#follow").textContent = location.host;
$("#code").textContent = CODE;
let qr = "";
qrSVG(`${location.origin}/p/${id}`).then((svg) => { qr = svg; $("#qr").innerHTML = svg; if (S) render(); });

// Snow.
const snow = $("#snow");
for (let i = 0; i < 40; i++) {
  const f = document.createElement("div");
  f.className = "flake";
  f.textContent = i % 3 ? "•" : "❄";
  f.style.left = Math.random() * 100 + "vw";
  f.style.fontSize = 0.6 + Math.random() * 1.6 + "vw";
  f.style.animationDuration = 9 + Math.random() * 14 + "s";
  f.style.animationDelay = -Math.random() * 20 + "s";
  snow.appendChild(f);
}

// Keep the TV awake and offer full screen.
async function wake() {
  try { if ("wakeLock" in navigator) await navigator.wakeLock.request("screen"); } catch {}
}
wake();
document.addEventListener("visibilitychange", () => { if (!document.hidden) wake(); });
// iPhone Safari has no full screen for pages. There the button explains
// Add to Home Screen, which opens this screen without browser bars.
const fsBtn = $("#fs");
const canFs = !!(document.fullscreenEnabled || document.webkitFullscreenEnabled);
if (navigator.standalone || matchMedia("(display-mode: standalone)").matches) fsBtn.classList.add("hidden");
let fsTip;
fsBtn.addEventListener("click", async () => {
  wake();
  const el = document.documentElement;
  const go = el.requestFullscreen || el.webkitRequestFullscreen;
  if (canFs && go) {
    try { await go.call(el); return; } catch {}
  }
  fsBtn.textContent = "No full screen in iPhone Safari: tap Share, then Add to Home Screen, and open it from your home screen. Turn the phone sideways.";
  clearTimeout(fsTip);
  fsTip = setTimeout(() => { fsBtn.textContent = "⛶ Full screen"; }, 9000);
});
const fsChange = () => fsBtn.classList.toggle("hidden", !!(document.fullscreenElement || document.webkitFullscreenElement));
document.addEventListener("fullscreenchange", fsChange);
document.addEventListener("webkitfullscreenchange", fsChange);

function render() {
  $("#title").textContent = S.title;
  document.title = S.title;
  renderNow();
  if (S.tv !== mode) {
    mode = S.tv;
    $("#stage").innerHTML = "";
    delete $("#stage").dataset.key;
    delete $("#stage").dataset.draft;
    $("#stage").style.gridTemplateColumns = "";
    $("#stage").className = mode === "draft" ? "tv-draft" : mode === "final" ? "tv-final" : "tv-board";
  }
  const cur = S.events.find((e) => e.id === S.current);
  if (mode === "draft" && S.teams.length) renderDraft();
  else if (mode === "final" && S.teams.length) renderFinal();
  else if (cur) renderGame(cur);
  else renderBoard();
  renderFeed();
  renderVote();
  renderTrivia();
  renderTimer();
  renderOverlay();
  first = false;
}

function renderNow() {
  const el = $("#now");
  const cur = S.events.find((e) => e.id === S.current);
  if (S.announce) el.innerHTML = `<div class="tv-now announce"><div><div class="kicker">Announcement</div><div class="ev">${esc(S.announce.text)}</div></div></div>`;
  else if (cur && S.tv === "draft") el.innerHTML = `<div class="tv-now"><div><div class="kicker">Up next</div><div class="ev">${esc(cur.name)}</div></div></div>`;
  else el.innerHTML = "";
}

function renderBoard() {
  const stage = $("#stage");
  if (stage.className !== "tv-board") { stage.innerHTML = ""; stage.className = "tv-board"; }
  if (!S.teams.length) {
    const key = "empty:" + S.players.map((p) => p.name).join() + ":" + !!qr;
    if (stage.dataset.key !== key) {
      stage.dataset.key = key;
      stage.innerHTML = `<div class="tv-empty"><h2>Welcome! Come on in</h2>
        <div class="join-grid"><div class="qr-big">${qr}</div>
        <div class="join-how"><p>Scan the code, or go to</p><div class="join-url">${esc(location.host)}</div><p>and type the party code</p><div class="join-code">${CODE}</div></div></div>
        <p>Teams get drafted at random once everyone's here.</p>
        ${S.players.length ? `<div class="here">${S.players.map((p) => `<span>${esc(p.name)}</span>`).join("")}</div>` : ""}</div>`;
    }
    lastTotals = {};
    return;
  }
  if (stage.querySelector(".tv-empty")) { stage.innerHTML = ""; delete stage.dataset.key; }
  const rows = standings(S);
  const h = stage.clientHeight || window.innerHeight * 0.6;
  const gap = Math.max(8, h * 0.025);
  const rowH = Math.min((h - gap * (rows.length - 1)) / rows.length, window.innerHeight * 0.17);
  const present = new Set();
  const sw = S.sweater && S.sweater.pid ? teamOf(S, S.sweater.pid) : null;
  rows.forEach((r, i) => {
    const t = r.team;
    present.add(t.id);
    let el = stage.querySelector(`[data-tid="${t.id}"]`);
    if (!el) {
      el = document.createElement("div");
      el.dataset.tid = t.id;
      el.innerHTML = `<div class="rk"></div><div class="mid"><div class="tn"></div><div class="who"></div></div><div class="tot"></div>`;
      el.style.top = i * (rowH + gap) + "px";
      stage.appendChild(el);
    }
    el.className = `tv-team c-${t.color}`;
    el.style.height = rowH + "px";
    el.style.top = i * (rowH + gap) + "px";
    const rk = el.querySelector(".rk");
    rk.className = "rk" + (r.total > 0 && r.rank <= 3 ? " m" + r.rank : "");
    rk.textContent = rows.some((x) => x.total) ? ordinal(r.rank) : "–";
    el.querySelector(".tn").innerHTML = esc(t.name) + (sw && sw.id === t.id ? `<span class="sweater">🧶 Ugliest Sweater: ${esc(playerName(S, S.sweater.pid))}</span>` : "");
    el.querySelector(".who").textContent = t.players.map((pid) => playerName(S, pid)).join(" · ");
    const tot = el.querySelector(".tot");
    if (tot.textContent !== String(r.total)) {
      tot.textContent = r.total;
      if (!first && lastTotals[t.id] !== undefined && lastTotals[t.id] !== r.total) {
        tot.classList.remove("bump");
        void tot.offsetWidth;
        tot.classList.add("bump");
      }
    }
    lastTotals[t.id] = r.total;
  });
  stage.querySelectorAll("[data-tid]").forEach((el) => { if (!present.has(el.dataset.tid)) el.remove(); });
}

// The game screen: shows while an event is running, with the clock and each team's turn.
const lastUp = {};
function renderGame(cur) {
  const stage = $("#stage");
  if (stage.className !== "tv-game") { stage.innerHTML = ""; stage.className = "tv-game"; delete stage.dataset.key; }
  const g = S.game && S.game.eid === cur.id ? S.game : null;
  const rows = standings(S);
  const key = JSON.stringify([cur.id, cur.name, cur.kind, g, S.teams.map((t) => [t.id, t.name, t.color, t.players.join()]), S.players.map((p) => p.name), rows.map((r) => [r.team.id, r.total])]);
  if (stage.dataset.key === key) return;
  stage.dataset.key = key;
  const relay = g ? g.relay : cur.kind === "relay";
  const status = !g
    ? relay ? "Each team's first player gets picked when the host hits start. No prepping!" : "The host keeps score. Points show up below."
    : g.endAt ? "That's the game!" : relay ? "Done with your turn? A teammate taps Done on their phone and the next player is picked." : "Go go go!";
  const card = (t) => {
    const run = g && g.teams[t.id];
    const head = `<h3>${esc(t.name)}</h3>`;
    if (run && run.timeUp) {
      return `<div class="g-team fin c-${esc(t.color)}">${head}<div class="g-place m${run.place <= 3 ? run.place : 0}">${ordinal(run.place)}</div><div class="g-lbl">Time's up · ${run.done.length} of ${run.turns} turns</div></div>`;
    }
    if (g && g.endAt && relay && run && !run.finishedAt) return `<div class="g-team c-${esc(t.color)}">${head}<div class="g-lbl">Time's up</div></div>`;
    if (run && run.finishedAt) {
      return `<div class="g-team fin c-${esc(t.color)}">${head}<div class="g-place m${run.place <= 3 ? run.place : 0}">${ordinal(run.place)}</div><div class="g-lbl">${fmtTime(runSecs(run, g), true)}</div></div>`;
    }
    if (relay && run && run.up) {
      const changed = lastUp[t.id] !== undefined && lastUp[t.id] !== run.up;
      lastUp[t.id] = run.up;
      const pips = Array.from({ length: run.turns }, (_, i) => `<i class="${i < run.done.length ? "on" : i === run.done.length ? "now" : ""}"></i>`).join("");
      return `<div class="g-team c-${esc(t.color)}">${head}<div class="g-lbl">${run.done.length ? "Next up" : "First up"}</div><div class="g-up${changed ? " pop" : ""}">${esc(playerName(S, run.up))}</div><div class="g-pips">${pips}</div><div class="g-lbl">Turn ${run.done.length + 1} of ${run.turns}</div></div>`;
    }
    if (relay && !g) return `<div class="g-team c-${esc(t.color)}">${head}<div class="g-lbl">First up</div><div class="g-up mystery">?</div><div class="g-who">${esc(t.players.map((p) => playerName(S, p)).join(" · "))}</div></div>`;
    const pts = Number(cur.scores[t.id]) || 0;
    return `<div class="g-team c-${esc(t.color)}">${head}<div class="g-who">${esc(t.players.map((p) => playerName(S, p)).join(" · "))}</div>${pts ? `<div class="g-up">${pts} ${pts === 1 ? "pt" : "pts"}</div>` : ""}</div>`;
  };
  const teamsHTML = S.teams.length
    ? `<div class="g-teams" id="gteams">${S.teams.map(card).join("")}</div>`
    : `<div class="g-teams g-noteams" id="gteams"><div class="g-team"><h3>Teams get drafted first</h3><div class="g-who">Join with code <b class="code">${CODE}</b> at ${esc(location.host)}</div>${S.players.length ? `<div class="g-who">${S.players.length} here: ${esc(S.players.map((p) => p.name).join(" · "))}</div>` : ""}</div></div>`;
  stage.innerHTML = `
    <div class="g-top"><div class="grow"><div class="kicker">${!g ? (relay ? "Up next" : "Now playing") : g.endAt ? "Finished" : "Now playing"}</div><h2 class="g-name">${esc(cur.name)}</h2><p class="g-status">${status}</p></div>
      <div class="g-clock" id="gclock"><span class="tl"></span><span class="tnum">0:00</span></div></div>
    ${teamsHTML}
    <div class="g-standings">${rows.map((r) => `<span class="c-${esc(r.team.color)}"><i class="dot"></i>${rows.some((x) => x.total) ? ordinal(r.rank) : "–"} ${esc(r.team.name)} <b>${r.total}</b></span>`).join("")}</div>`;
  $("#gteams").style.gridTemplateColumns = `repeat(${Math.max(1, S.teams.length)}, 1fr)`;
  tickGame();
}
const runSecs = (run, g) => (run.ms != null ? run.ms : run.finishedAt - g.startAt) / 1000;
// The game screen's big clock is the party timer (the Timer tab drives it).
function tickGame() {
  const el = document.getElementById("gclock");
  if (!el || !S) return;
  const t = S.timer;
  if (!t) { el.className = "g-clock idle"; el.querySelector(".tl").textContent = ""; el.querySelector(".tnum").textContent = "0:00"; return; }
  const v = timerValue(t);
  const down = t.seconds > 0;
  const done = down && v <= 0;
  el.className = "g-clock" + (done ? " done" : down && v <= 10 ? " low" : "") + (t.pausedAt ? " stopped" : "");
  el.querySelector(".tl").textContent = t.pausedAt ? "Paused" : done ? "" : down ? "Time left" : "";
  el.querySelector(".tnum").textContent = done ? "TIME!" : fmtTime(v, !down);
}

function renderDraft() {
  const stage = $("#stage");
  const seenKey = `tg:draft:${id}`;
  const animate = !first || Number(sessionStorage.getItem(seenKey)) !== S.draftId;
  const key = S.draftId + ":" + S.teams.map((t) => t.name + t.color + t.players.join()).join("|");
  if (stage.dataset.key === key) return;
  const fresh = stage.dataset.draft !== String(S.draftId);
  stage.dataset.key = key;
  stage.dataset.draft = S.draftId;
  stage.style.gridTemplateColumns = `repeat(${S.teams.length}, 1fr)`;
  const order = S.draftOrder || [];
  stage.innerHTML = S.teams.map((t) => `<div class="col c-${esc(t.color)}"><h2>${esc(t.name)}</h2>${t.players.map((pid) => {
    const i = order.indexOf(pid);
    const delay = animate && fresh && i >= 0 ? (0.6 + i * 0.7).toFixed(2) : null;
    return `<div class="p${delay ? " pop" : ""}" data-delay="${delay || ""}">${esc(playerName(S, pid))}</div>`;
  }).join("")}</div>`).join("");
  stage.querySelectorAll("[data-delay]").forEach((el) => { if (el.dataset.delay) el.style.animationDelay = el.dataset.delay + "s"; });
  sessionStorage.setItem(seenKey, S.draftId);
}

function renderFinal() {
  const stage = $("#stage");
  const rows = standings(S);
  const key = JSON.stringify([rows.map((r) => [r.team.id, r.total, r.rank]), S.sweater, S.order, S.teams.map((t) => t.name)]);
  if (stage.dataset.key === key) return;
  stage.dataset.key = key;
  const spot = (r, p) => r ? `<div class="spot p${p} c-${esc(r.team.color)}">
      <div class="medal">${ordinal(r.rank)}</div>
      <div class="tn">${esc(r.team.name)}</div>
      <div class="who">${esc(r.team.players.map((pid) => playerName(S, pid)).join(" · "))}</div>
      <div class="block">${r.total}</div></div>` : `<div></div>`;
  const sw = S.sweater && S.sweater.pid ? playerName(S, S.sweater.pid) : null;
  const order = S.order || [];
  stage.innerHTML = `
    <div class="podium">${spot(rows[1], 2)}${spot(rows[0], 1)}${spot(rows[2], 3)}</div>
    <div class="final-side">
      ${sw ? `<div class="trophy"><div class="kicker">🏆 Ugliest Sweater</div><div class="nm">${esc(sw)}</div></div>` : ""}
      <div class="picks"><h3>🎁 White elephant pick order</h3><ol>${order.map((o) => `<li>${esc(playerName(S, o.pid))}</li>`).join("")}</ol></div>
    </div>`;
}

function renderFeed() {
  const box = $("#feed");
  for (const f of S.feed || []) {
    if (seenFeed.has(f.id)) continue;
    seenFeed.add(f.id);
    if (first || Date.now() - f.at > 20000) continue;
    const d = document.createElement("div");
    d.textContent = f.text;
    box.appendChild(d);
    setTimeout(() => d.remove(), 6000);
    while (box.children.length > 2) box.firstChild.remove();
  }
}

function renderOverlay() {
  const ov = $("#overlay");
  const d = S.dice;
  if (!d) { ov.innerHTML = ""; lastDice = 0; return; }
  if (d.id === lastDice) return;
  lastDice = d.id;
  // On first load, only show a roll that just happened.
  if (first && Date.now() - d.at > 15000) return;
  clearTimeout(overlayTimer);
  const label = d.label ? `<div class="label">${esc(d.label)}</div>` : `<div class="label">${d.kind === "pick" ? "Fate picks…" : "The dice decide…"}</div>`;
  if (d.kind === "pick") {
    ov.innerHTML = `<div class="tv-overlay">${label}<div class="pick" id="pickname"></div></div>`;
    const el = $("#pickname");
    let n = 0;
    const steps = 18;
    const spin = () => {
      if (n < steps) {
        el.textContent = d.pool[Math.floor(Math.random() * d.pool.length)];
        n++;
        setTimeout(spin, 60 + n * 12);
      } else {
        el.textContent = d.result;
        el.classList.add("landed");
      }
    };
    spin();
  } else {
    const doubles = d.faces.length > 1 && d.faces.every((f) => f === d.faces[0]);
    ov.innerHTML = `<div class="tv-overlay">${label}<div class="dice" id="dice">${d.faces.map(() => dieHTML(1 + Math.floor(Math.random() * d.sides), d.sides, "rolling")).join("")}</div><div class="sum" id="sum"></div></div>`;
    let ticks = 0;
    const roll = setInterval(() => {
      ticks++;
      if (ticks < 12) {
        $("#dice").innerHTML = d.faces.map(() => dieHTML(1 + Math.floor(Math.random() * d.sides), d.sides, "rolling")).join("");
      } else {
        clearInterval(roll);
        $("#dice").innerHTML = d.faces.map((f) => dieHTML(f, d.sides, doubles ? "doubles" : "")).join("");
        const total = d.faces.reduce((a, b) => a + b, 0);
        $("#sum").textContent = doubles ? `DOUBLES! (${total})` : d.faces.length > 1 ? `Total ${total}` : "";
      }
    }, 130);
  }
  overlayTimer = setTimeout(() => { ov.innerHTML = ""; }, 14000);
}

function renderVote() {
  const box = $("#vote");
  const v = S.vote;
  let key = "";
  if (v && v.open) key = `open:${v.count}:${S.players.length}:${!!qr}`;
  else if (v && v.shown && v.results) key = "res:" + JSON.stringify(v.results.slice(0, 3));
  if (box.dataset.key === key) return;
  box.dataset.key = key;
  if (!key) { box.innerHTML = ""; return; }
  if (v.open) {
    box.innerHTML = `<div class="tv-trivia"><div class="qcard vote-card">
      <div class="qnum">🧶 Ugly sweater vote</div>
      <div class="vote-grid"><div class="qr-big">${qr}</div>
      <div><div class="qtext">Vote on your phone: rank your top 3 sweaters</div>
      <div class="vote-count"><b>${v.count}</b> of ${S.players.length} voted</div>
      <p class="muted">Already on the standings page? The vote just popped up there. New here? Scan the code. No voting for yourself.</p></div></div></div></div>`;
    return;
  }
  const top = v.results.slice(0, 3);
  const spot = (r, p) => r ? `<div class="spot p${p}"><div class="medal">${["", "1st", "2nd", "3rd"][p]}</div><div class="tn">${esc(playerName(S, r.pid))}</div><div class="who">${r.points} points</div><div class="block"></div></div>` : `<div></div>`;
  box.innerHTML = `<div class="tv-trivia solid"><div class="vote-res"><h2>🧶 Ugliest Sweater</h2><div class="podium">${spot(top[1], 2)}${spot(top[0], 1)}${spot(top[2], 3)}</div></div></div>`;
}

function renderTrivia() {
  const box = $("#trivia");
  const T = S.trivia;
  const sh = T && T.showing;
  const q = sh && T.questions.find((x) => x.id === sh.qid);
  const n = sh ? (sh.answered || []).length : 0;
  const right = sh && sh.answers ? sh.answers.filter((r) => r.ok).map((r) => playerName(S, r.pid)) : null;
  const extra = right ? `<div class="qnum">${right.length ? "✅ " + esc(right.join(", ")) : "Nobody got it!"}</div>` : n ? `<div class="qnum">${n} answer${n === 1 ? "" : "s"} in</div>` : `<div class="qnum">Answer on your phone</div>`;
  const key = q ? `${q.id}:${sh.revealed}:${q.q}:${q.a}:${extra}` : "";
  if (box.dataset.key === key) return;
  box.dataset.key = key;
  box.dataset.qid = q ? q.id : "";
  if (!q) { box.innerHTML = ""; return; }
  box.innerHTML = `<div class="tv-trivia"><div class="qcard"><div class="qnum">Trivia · question ${sh.n}</div><div class="qtext">${esc(q.q)}</div>${sh.revealed ? `<div class="qans">${esc(q.a || "—")}</div>` : ""}${extra}</div></div>`;
}

// Timer: drawn every frame from the shared start time, so a refresh never resets it.
let beeped = 0;
let audio = null;
function unlockAudio() {
  try { audio = audio || new (window.AudioContext || window.webkitAudioContext)(); audio.resume(); } catch {}
}
document.addEventListener("click", unlockAudio);
document.addEventListener("keydown", unlockAudio);
function buzzer() {
  if (!audio) return;
  try {
    const t0 = audio.currentTime;
    for (let i = 0; i < 3; i++) {
      const o = audio.createOscillator(), g = audio.createGain();
      o.type = "square";
      o.frequency.value = 520;
      g.gain.setValueAtTime(0.0001, t0 + i * 0.35);
      g.gain.exponentialRampToValueAtTime(0.25, t0 + i * 0.35 + 0.02);
      g.gain.exponentialRampToValueAtTime(0.0001, t0 + i * 0.35 + 0.28);
      o.connect(g).connect(audio.destination);
      o.start(t0 + i * 0.35);
      o.stop(t0 + i * 0.35 + 0.3);
    }
  } catch {}
}
function renderTimer() {
  const box = $("#timer");
  const t = S && S.timer;
  if (!t) { if (box.innerHTML) box.innerHTML = ""; return; }
  const v = timerValue(t);
  const down = t.seconds > 0;
  const done = down && v <= 0;
  if (done && beeped !== t.id) {
    beeped = t.id;
    // Only buzz for a timer that ran out just now, not one that ended before this screen loaded.
    if (Date.now() - (t.startAt + t.seconds * 1000) < 5000) buzzer();
  }
  if ($("#stage").className === "tv-game") { if (box.innerHTML) box.innerHTML = ""; return; }
  if (!box.firstChild) box.innerHTML = `<div class="tv-timer"><span class="tl"></span><span class="tnum"></span></div>`;
  const el = box.firstChild;
  el.className = "tv-timer" + (done ? " done" : down && v <= 10 ? " low" : "") + (t.pausedAt ? " paused" : "");
  el.querySelector(".tl").textContent = t.pausedAt ? "Paused" : done ? "" : down ? "Time left" : "Stopwatch";
  el.querySelector(".tnum").textContent = done ? "TIME!" : fmtTime(v, !down);
}
(function tick() { renderTimer(); tickGame(); requestAnimationFrame(tick); })();

window.addEventListener("resize", () => { if (S && mode === "board") renderBoard(); });

follow(id, (s) => {
  if (!s) { $("#title").textContent = "No party here. Check the link."; return; }
  S = s;
  render();
}, 1500);
