import { $, esc, partyId, follow, toast, copy, qrSVG, timerValue, fmtTime, clock } from "/common.js";
import { standings, totals, teamOf, playerName, ordinal, TEAM_COLORS } from "/shared.js";

const id = partyId();
const KEY_NAME = "tg:key:" + id;

// The host key arrives in the # part of the link; keep it on this phone and tidy the address bar.
const hashKey = new URLSearchParams(location.hash.slice(1)).get("k");
if (hashKey) {
  localStorage.setItem(KEY_NAME, hashKey);
  history.replaceState(null, "", location.pathname);
}
const key = localStorage.getItem(KEY_NAME);

let S = null;
let openMenu = null;
let teamCountTouched = false;
let tab = sessionStorage.getItem("tg:tab") || "score";

const links = {
  tv: `${location.origin}/p/${id}/tv`,
  view: `${location.origin}/p/${id}`,
  host: () => `${location.origin}/p/${id}/host#k=${key}`,
};

/* ---------- talking to the server ---------- */
let pending = 0;
function saving(text, bad = false) {
  const el = $("#saving");
  el.textContent = text;
  el.classList.toggle("bad", bad);
}

async function op(type, payload = {}) {
  pending++;
  saving("Saving…");
  for (let attempt = 0; attempt < 4; attempt++) {
    try {
      const r = await fetch(`/api/p/${id}/op`, {
        method: "POST",
        headers: { "content-type": "application/json", "x-host-key": key },
        body: JSON.stringify({ type, ...payload }),
      });
      const d = await r.json().catch(() => ({}));
      pending--;
      if (d.state) feed.bump(d.state);
      if (r.status === 403) { showNoKey(); return false; }
      if (!r.ok) { saving(pending ? "Saving…" : "Saved ✓"); toast(d.error || "Couldn't do that", true); return false; }
      saving(pending ? "Saving…" : "Saved ✓");
      return true;
    } catch {
      saving("No signal, retrying…", true);
      await new Promise((res) => setTimeout(res, 800 * (attempt + 1)));
    }
  }
  pending--;
  saving("Not saved! Check Wi-Fi", true);
  toast("That didn't save. Check the Wi-Fi and tap again.", true);
  return false;
}

function showNoKey() {
  $("#app").classList.add("hidden");
  $("#tabs").classList.add("hidden");
  $("#nokey").classList.remove("hidden");
  $("#nokey-view").href = `/p/${id}`;
}

/* ---------- tabs ---------- */
function setTab(t) {
  tab = t;
  sessionStorage.setItem("tg:tab", t);
  document.querySelectorAll("section[data-tab]").forEach((s) => s.classList.toggle("hidden", s.dataset.tab !== t));
  document.querySelectorAll("#tabs button").forEach((b) => b.setAttribute("aria-selected", String(b.dataset.tab === t)));
  window.scrollTo(0, 0);
}
document.querySelectorAll("#tabs button").forEach((b) => b.addEventListener("click", () => setTab(b.dataset.tab)));

/* ---------- rendering ---------- */
const SUGGEST = ["Bonus points", "Penalty box", "Candy cane hunt", "Minute to win it", "Name that carol", "Blindfold wrapping", "Snowball toss", "Gingerbread build"];

function render() {
  if (!S) return;
  S.door = S.door || [];
  S.seated = S.seated || {};
  $("#title").textContent = S.title;
  document.title = "Host · " + S.title;
  renderDoor();
  renderScore();
  renderTeams();
  renderFate();
  renderTrivia();
  renderFinale();
}

function teamLabel(t) {
  return `<span class="dot c-${esc(t.color)}"></span>${esc(t.name)}`;
}

function renderDoor() {
  const box = $("#door");
  box.innerHTML = S.door.length
    ? `<div class="card stack door-card"><div class="row"><h2 class="grow"><span class="door-pulse">🚪</span> At the door (${S.door.length})</h2>${S.door.length > 1 ? `<button class="btn btn-sm btn-go" data-act="admitall">Let all in</button>` : ""}</div>
      <div>${(() => { const claimed = new Set(Object.values(S.seated)); return S.door.map((d) => {
        const claim = S.players.find((p) => p.name.toLowerCase() === d.name.toLowerCase() && !claimed.has(p.id));
        if (claim) claimed.add(claim.id);
        return `<div class="door-row"><b class="grow">${esc(d.name)}${claim ? ` <span class="muted">(on your list)</span>` : ""}</b><button class="btn btn-sm btn-go" data-act="admit" data-kid="${esc(d.kid)}">Let in</button><button class="btn btn-sm" data-act="deny" data-kid="${esc(d.kid)}" aria-label="Turn ${esc(d.name)} away">✕</button></div>`;
      }).join(""); })()}</div></div>`
    : "";
  $("#door-ask").classList.toggle("btn-go", S.doorMode !== "open");
  $("#door-open").classList.toggle("btn-go", S.doorMode === "open");
}

// Controls for the game screen on the current event: start, turns, finishes.
function gameControls(cur) {
  const g = S.game && S.game.eid === cur.id ? S.game : null;
  const relay = cur.kind === "relay";
  if (!g) {
    return `<button class="btn btn-red btn-big" data-act="gstart">▶ ${relay ? "Start game" : "Start the clock"}</button>
      <p class="muted m0">${relay ? "Picks each team's first player at random and starts the clock on the TV. Teams tap Done on a phone, then the next player is picked." : "Starts the clock on the TV. Tap 🏁 as each team finishes."}</p>`;
  }
  const rows = S.teams.map((t) => {
    const run = g.teams[t.id];
    if (run && run.timeUp) return `<div class="turn-row c-${esc(t.color)}"><div>${teamLabel(t)}</div><div class="up">⏰ ${ordinal(run.place)} · ${run.done.length}/${run.turns} turns</div></div>`;
    if (run && run.finishedAt) return `<div class="turn-row c-${esc(t.color)}"><div>${teamLabel(t)}</div><div class="up">🏁 ${ordinal(run.place)} · ${fmtTime((run.ms != null ? run.ms : run.finishedAt - g.startAt) / 1000, true)}</div></div>`;
    if (g.endAt) return `<div class="turn-row c-${esc(t.color)}"><div>${teamLabel(t)}</div><div class="muted">didn't finish</div></div>`;
    if (g.relay && run && run.up) return `<div class="turn-row c-${esc(t.color)}"><div>${teamLabel(t)}<div class="up">Up: ${esc(playerName(S, run.up))} <span class="muted">(${run.done.length + 1}/${run.turns})</span></div></div><button class="btn btn-sm" data-act="gturn" data-tid="${t.id}" data-up="${esc(run.up)}">✓ Done</button></div>`;
    return `<div class="turn-row c-${esc(t.color)}"><div>${teamLabel(t)}</div><button class="btn btn-sm" data-act="gfinish" data-tid="${t.id}">🏁 Finished</button></div>`;
  }).join("");
  return `<div class="row"><div class="grow kicker">${g.endAt ? "Game over" : "Game on"}</div><div class="phone-clock" id="hclock"></div></div>${rows}
    <div class="row wrap">${S.timer ? `<button class="btn btn-sm grow" data-act="gpause">${S.timer.pausedAt ? "▶ Resume clock" : "⏸ Pause clock"}</button>` : ""}${g.endAt ? "" : `<button class="btn btn-sm grow" data-act="gend">■ End game</button>`}<button class="btn btn-sm grow" data-act="greset">↺ Reset</button></div>
    <p class="muted m0">The clock is the TV timer: the Timer tab can pause it or switch to a countdown.</p>`;
}
function tickHostClock() {
  const el = document.getElementById("hclock");
  if (!el || !S) return;
  const t = S.timer;
  el.textContent = t ? fmtTime(timerValue(t), !t.seconds) : "";
}
setInterval(tickHostClock, 500);

function renderScore() {
  const rows = standings(S);
  $("#mini").innerHTML = rows.length
    ? rows.map((r) => `<span class="chip c-${esc(r.team.color)}"><span class="dot"></span>${ordinal(r.rank)} · ${esc(r.team.name)} · <b>${r.total}</b></span>`).join("")
    : `<span class="muted">No teams yet. Go to <b>Teams</b> to add guests and draft.</span>`;

  const cur = S.events.find((e) => e.id === S.current);
  const cardEl = $("#current");
  if (!cur) {
    cardEl.innerHTML = `<div class="card"><div class="kicker">Now playing</div><p class="m0">Nothing yet. Tap an event below to start it (it shows on the TV).</p></div>`;
  } else if (!S.teams.length) {
    cardEl.innerHTML = `<div class="card"><div class="kicker">Now playing</div><h2>${esc(cur.name)}</h2><p>Draft teams first (Teams tab), then score here.</p></div>`;
  } else {
    const nPlaces = Math.min(S.teams.length, S.placePoints.length);
    const places = cur.places || {};
    cardEl.innerHTML = `<div class="card">
      <div class="row"><div class="grow"><div class="kicker">Now playing${cur.kind === "relay" ? " · relay" : ""}</div><h2>${esc(cur.name)}</h2></div>
      <button class="btn btn-sm btn-go" data-act="done" data-eid="${cur.id}">✓ Done</button></div>
      <div class="stack game-ctl">${gameControls(cur)}</div>
      <p class="muted m0">Adjust: tap a place (${S.placePoints.slice(0, nPlaces).map((p, i) => ordinal(i + 1) + " = " + p).join(", ")}) or add points.</p>
      ${S.teams.map((t) => {
        const pts = Number(cur.scores[t.id]) || 0;
        return `<div class="team-row c-${esc(t.color)}">
          <div class="name">${teamLabel(t)}</div><div class="pts">${pts}</div>
          <div class="stepper">
            ${Array.from({ length: nPlaces }, (_, i) => `<button class="btn btn-sm place-btn" aria-pressed="${places[t.id] === i + 1}" data-act="place" data-eid="${cur.id}" data-tid="${t.id}" data-place="${places[t.id] === i + 1 ? 0 : i + 1}">${ordinal(i + 1)}</button>`).join("")}
            <button class="btn btn-sm" data-act="pts" data-eid="${cur.id}" data-tid="${t.id}" data-d="-1">−1</button>
            <button class="btn btn-sm" data-act="pts" data-eid="${cur.id}" data-tid="${t.id}" data-d="1">+1</button>
            <button class="btn btn-sm" data-act="pts" data-eid="${cur.id}" data-tid="${t.id}" data-d="5">+5</button>
          </div></div>`;
      }).join("")}
    </div>`;
  }

  $("#events").innerHTML = S.events.length
    ? S.events.map((e, i) => {
        const sum = Object.entries(e.scores).filter(([, v]) => v).map(([tid, v]) => {
          const t = S.teams.find((x) => x.id === tid);
          return t ? `${esc(t.name.split(" ").slice(-1)[0])} ${v}` : "";
        }).filter(Boolean).join(" · ");
        return `<div class="event-row ${e.done ? "done" : ""} ${S.current === e.id ? "current" : ""}">
          <div class="ename">${esc(e.name)}${e.kind === "relay" ? ` <span class="tag">relay</span>` : ""}${sum ? `<div class="muted">${sum}</div>` : ""}</div>
          ${S.current === e.id ? "" : `<button class="btn btn-sm ${e.done ? "" : "btn-go"}" data-act="start" data-eid="${e.id}">${e.done ? "Reopen" : "Start"}</button>`}
          <button class="btn btn-sm" data-act="emenu" data-eid="${e.id}" aria-expanded="${openMenu === e.id}" aria-label="More for ${esc(e.name)}">⋯</button>
        </div>${openMenu === e.id ? `<div class="row wrap event-menu">
          <button class="btn btn-sm" data-act="erename" data-eid="${e.id}">Rename</button>
          <button class="btn btn-sm" data-act="eup" data-eid="${e.id}" ${i === 0 ? "disabled" : ""}>↑</button>
          <button class="btn btn-sm" data-act="edown" data-eid="${e.id}" ${i === S.events.length - 1 ? "disabled" : ""}>↓</button>
          <button class="btn btn-sm" data-act="ekind" data-eid="${e.id}">${e.kind === "relay" ? "Turn relay off" : "Make it a relay"}</button>
          <button class="btn btn-sm" data-act="etoggle" data-eid="${e.id}">${e.done ? "Not done" : "Mark done"}</button>
          <button class="btn btn-sm" data-act="eclear" data-eid="${e.id}">Clear points</button>
          <button class="btn btn-sm btn-red" data-act="edel" data-eid="${e.id}">Delete</button></div>` : ""}`;
      }).join("")
    : `<p class="muted">No events yet.</p>`;

  const have = new Set(S.events.map((e) => e.name.toLowerCase()));
  $("#suggest").innerHTML = SUGGEST.filter((n) => !have.has(n.toLowerCase())).slice(0, 6)
    .map((n) => `<button type="button" class="chip" data-act="suggest" data-name="${esc(n)}">+ ${esc(n)}</button>`).join("");
}

function renderTeams() {
  $("#guest-count").textContent = S.players.length ? `(${S.players.length})` : "";
  const drafted = S.teams.length > 0;
  $("#guests").innerHTML = S.players.map((p) => `<span class="chip">${esc(p.name)}<button type="button" data-act="rmguest" data-pid="${p.id}" aria-label="Remove ${esc(p.name)}">×</button></span>`).join("");

  const sel = $("#team-count");
  const n = S.players.length;
  const want = (teamCountTouched && sel.value) || String(S.teams.length || (n >= 12 ? 4 : n >= 6 ? 3 : 2));
  const opts = [];
  for (let k = 2; k <= 6; k++) {
    const size = n ? Math.floor(n / k) : 0;
    const extra = n ? n % k : 0;
    const desc = n ? (extra ? `${size}–${size + 1} each` : `${size} each`) : "";
    opts.push(`<option value="${k}">${k} teams${desc ? " · " + desc : ""}</option>`);
  }
  sel.innerHTML = opts.join("");
  sel.value = want;
  $("#draft").textContent = drafted ? "🎲 Redraft" : "🎲 Draft";
  $("#draft-hint").textContent = drafted
    ? "Redrafting reshuffles everyone. New guests who arrive late go on the smallest team automatically."
    : "Shuffles everyone into teams and shows it on the TV.";

  const teamOpts = (sel) => S.teams.map((t) => `<option value="${t.id}" ${t.id === sel ? "selected" : ""}>${esc(t.name)}</option>`).join("");
  $("#teams").innerHTML = S.teams.map((t) => `
    <div class="card team-card stack c-${esc(t.color)}">
      <div class="row"><h3 class="grow">${esc(t.name)}</h3><button class="btn btn-sm" data-act="rnteam" data-tid="${t.id}">Rename</button></div>
      <div class="swatches">${TEAM_COLORS.map((c) => `<button type="button" class="swatch c-${c}" aria-label="${c}" aria-pressed="${t.color === c}" data-act="color" data-tid="${t.id}" data-color="${c}"></button>`).join("")}</div>
      <div>${t.players.map((pid) => `<div class="member-row"><span class="grow">${esc(playerName(S, pid))}</span><select data-act="move" data-pid="${pid}" aria-label="Move ${esc(playerName(S, pid))}">${teamOpts(t.id)}</select></div>`).join("") || `<span class="muted">Nobody yet</span>`}</div>
      ${t.players.length ? "" : `<button class="btn btn-sm" data-act="rmteam" data-tid="${t.id}">Remove team</button>`}
    </div>`).join("");
}

function renderFate() {
  const d = S.dice;
  if (!d) { $("#last-roll").textContent = ""; return; }
  if (d.kind === "pick") $("#last-roll").textContent = "→ " + d.result;
  else $("#last-roll").textContent = d.faces.join(" + ") + (d.faces.length > 1 ? " = " + d.faces.reduce((a, b) => a + b, 0) : "");
}

// Phone answers: names only until you reveal, though you can peek at the text.
let peek = { qid: null, answers: {} };
async function pollAnswers() {
  const sh = S && S.trivia && S.trivia.showing;
  if (!sh || sh.revealed || !(sh.answered || []).length) return;
  try {
    const r = await fetch(`/api/p/${id}/answers`, { headers: { "x-host-key": key }, cache: "no-store" });
    if (!r.ok) return;
    const d = await r.json();
    if (JSON.stringify(d) !== JSON.stringify(peek)) { peek = d; renderTrivia(); }
  } catch {}
}
setInterval(pollAnswers, 2500);
function answersBlock(sh) {
  const teamName = (pid) => { const t = S.teams.find((x) => x.players.includes(pid)); return t ? ` <span class="muted">· ${esc(t.name)}</span>` : ""; };
  if (sh.answers) {
    if (!sh.answers.length) return `<p class="m0 muted">No phone answers for this one.</p>`;
    const rows = sh.answers.map((r) => `<p class="m0"><button class="btn btn-sm${r.ok ? " btn-go" : ""}" data-act="tmark" data-pid="${esc(r.pid)}" data-ok="${r.ok ? "" : "1"}" type="button">${r.ok ? "✓ right" : "✗ wrong"}</button> <b>${esc(playerName(S, r.pid))}</b>${teamName(r.pid)}: ${esc(r.a)}</p>`).join("");
    return `<div class="kicker">Phone answers · tap to flip right/wrong</div>${rows}
      ${sh.awarded ? `<p class="m0"><span class="tag">points given</span></p>` : `<button class="btn btn-gold" data-act="taward" type="button">Give +1 to each team that got it</button>`}`;
  }
  const ids = sh.answered || [];
  const texts = peek.qid === sh.qid ? peek.answers : {};
  return `<div class="kicker">Phone answers · ${ids.length} in${ids.length ? "" : " (players answer under the question on their phones)"}</div>
    ${ids.map((pid) => `<p class="m0"><b>${esc(playerName(S, pid))}</b>${teamName(pid)}${texts[pid] ? `: <span class="muted">${esc(texts[pid])}</span>` : ""}</p>`).join("")}`;
}

function renderTrivia() {
  const T = S.trivia || { questions: [], showing: null };
  const sh = T.showing;
  const q = sh && T.questions.find((x) => x.id === sh.qid);
  const cur = S.events.find((e) => e.id === S.current);
  const next = T.questions.find((x) => !x.used);
  $("#trivia-now").innerHTML = q
    ? `<div class="card stack">
        <div class="kicker">On the TV · question ${sh.n}</div>
        <h2>${esc(q.q)}</h2>
        <div class="answer-peek"><b>Answer:</b> ${esc(q.a || "(none written)")} ${sh.revealed ? `<span class="tag">revealed</span>` : `<span class="muted">· only you see this</span>`}</div>
        <div class="row wrap">
          ${sh.revealed ? "" : `<button class="btn btn-gold grow" data-act="treveal">Reveal answer</button>`}
          <button class="btn grow" data-act="ttimer">⏱ 0:30</button>
          <button class="btn grow" data-act="thide">Hide</button>
          ${next ? `<button class="btn btn-go grow" data-act="tshow" data-qid="${next.id}">Next question →</button>` : ""}
        </div>
        ${answersBlock(sh)}
        ${S.teams.length ? `<div class="kicker">${sh.answers ? "Or by hand:" : "Who got it?"} +1 to ${esc(cur ? cur.name : "a new Trivia event")}</div>
        <div class="team-btns">${S.teams.map((t) => `<button class="btn btn-sm c-${esc(t.color)}" data-act="tpoint" data-tid="${t.id}"><span class="dot"></span>${esc(t.name)}${cur ? ` · ${Number(cur.scores[t.id]) || 0}` : ""}</button>`).join("")}</div>` : ""}
      </div>`
    : `<div class="card stack"><div class="kicker">Trivia</div><p class="m0">${T.questions.length ? "Tap <b>Show</b> on a question to put it on the TV. Start a Trivia event on the Score tab first so points land in it." : "Add your own questions or tap <b>+ Holiday pack</b> for 22 ready ones (holiday movies, songs and a few Madison ones)."}</p>
      ${next ? `<button class="btn btn-go" data-act="tshow" data-qid="${next.id}">Show question ${T.questions.indexOf(next) + 1} →</button>` : ""}</div>`;
  $("#trivia-pack").classList.toggle("hidden", T.questions.length >= 22);
  $("#trivia-list").innerHTML = T.questions.length
    ? T.questions.map((x, i) => `<div class="q-row ${x.used ? "used" : ""} ${sh && sh.qid === x.id ? "showing" : ""}">
        <div class="qn">${i + 1}</div>
        <div class="qt">${esc(x.q)}<div class="qa">${esc(x.a)}</div></div>
        <button class="btn btn-sm" data-act="tshow" data-qid="${x.id}">Show</button>
        <button class="btn btn-sm" data-act="tdel" data-qid="${x.id}" aria-label="Delete question">×</button>
      </div>`).join("")
    : `<p class="muted m0">No questions yet.</p>`;
}

function renderTimer() {
  const el = $("#timer-now");
  if (!S || !S.timer) { el.textContent = "No timer running"; el.classList.add("muted"); $("#timer-pause").textContent = "Pause"; return; }
  const v = timerValue(S.timer);
  el.classList.remove("muted");
  el.textContent = (S.timer.seconds ? "" : "⏱ ") + fmtTime(v, !S.timer.seconds) + (S.timer.pausedAt ? " (paused)" : S.timer.seconds && v <= 0 ? " Time!" : "");
  $("#timer-pause").textContent = S.timer.pausedAt ? "Resume" : "Pause";
}
setInterval(renderTimer, 250);

function renderVote() {
  const v = S.vote;
  const box = $("#vote-ctl");
  if (!v) {
    box.innerHTML = `<p class="muted m0">Guests rank their top 3 sweaters on their phones (3, 2 and 1 points, no voting for yourself).</p><button class="btn btn-gold" data-act="vopen">Open phone voting</button>`;
    return;
  }
  if (v.open) {
    box.innerHTML = `<div class="answer-peek"><b>Voting is open.</b> ${v.count} of ${S.players.length} voted. The TV shows the QR code.</div><button class="btn btn-red" data-act="vclose">Close voting</button>`;
    return;
  }
  const rows = (v.results || []).slice(0, 5).map((r, i) => `<li><b>${esc(playerName(S, r.pid))}</b> · ${r.points} pts${r.firsts ? ` · ${r.firsts}× first` : ""}</li>`).join("");
  const top = v.results && v.results[0];
  box.innerHTML = `<div class="answer-peek"><b>Voting closed</b> · ${v.count} votes<ol class="m0">${rows || "<li>No votes</li>"}</ol></div>
    <div class="row wrap">
      <button class="btn grow ${v.shown ? "" : "btn-gold"}" data-act="vshow" data-shown="${v.shown ? 0 : 1}">${v.shown ? "Hide results from TV" : "Show results on TV"}</button>
      ${top ? `<button class="btn btn-go grow" data-act="vcrown" data-pid="${top.pid}">Crown ${esc(playerName(S, top.pid))}</button>` : ""}
    </div>
    <button class="btn btn-sm" data-act="vreset">Start a new vote</button>`;
}

function renderFinale() {
  renderVote();
  const sel = $("#sweater-pid");
  const keep = sel.value || (S.sweater && S.sweater.pid) || "";
  sel.innerHTML = `<option value="">Pick the winner…</option>` + S.players.map((p) => `<option value="${p.id}">${esc(p.name)}${teamOf(S, p.id) ? " · " + esc(teamOf(S, p.id).name) : ""}</option>`).join("");
  sel.value = keep;
  if (S.sweater) {
    const t = teamOf(S, S.sweater.pid);
    $("#sweater-now").textContent = `Current winner: ${playerName(S, S.sweater.pid)}${t ? ` (+${S.sweater.points} for ${t.name})` : ""}`;
  } else $("#sweater-now").textContent = "No winner yet.";

  const rows = standings(S);
  const tied = rows.filter((r, i) => rows.some((o, j) => j !== i && o.rank === r.rank));
  $("#ties").textContent = tied.length ? `Tied right now: ${tied.map((r) => r.team.name).join(", ")}.` : "";
  $("#rolloff").classList.toggle("hidden", !tied.length);
  $("#show-final").textContent = S.tv === "final" ? "Medals are on the TV ✓" : "Show medals on the TV";

  const order = S.order;
  $("#order").innerHTML = order
    ? order.map((o) => `<li>${esc(playerName(S, o.pid))}</li>`).join("")
    : `<li class="muted">Made when you show the medals (from the standings at that moment).</li>`;
  $("#reorder").classList.toggle("hidden", !order);

  $("#link-tv").textContent = links.tv;
  $("#open-tv").href = links.tv;
  $("#link-view").textContent = links.view;
  $("#link-code").textContent = id.toUpperCase();
  $("#join-code").textContent = id.toUpperCase();
  $("#join-host").textContent = location.host;
  if (document.activeElement !== $("#set-title")) $("#set-title").value = S.title;
  if (document.activeElement !== $("#set-places")) $("#set-places").value = S.placePoints.join(", ");
}

/* ---------- actions ---------- */
document.addEventListener("click", async (e) => {
  const b = e.target.closest("[data-act]");
  if (!b || b.tagName === "SELECT") return;
  const { act, eid, tid, pid } = b.dataset;
  if (act === "pts") op("points", { eid, tid, delta: Number(b.dataset.d) });
  else if (act === "place") op("place", { eid, tid, place: Number(b.dataset.place) });
  else if (act === "done") op("eventDone", { eid, done: true });
  else if (act === "start") {
    const ev = S.events.find((x) => x.id === eid);
    if (ev && ev.done) await op("eventDone", { eid, done: false });
    op("current", { eid });
  } else if (act === "gstart") op("gameStart");
  else if (act === "gpause") { if (S.timer) op("timer", { action: S.timer.pausedAt ? "resume" : "pause" }); }
  else if (act === "gturn") op("turnDone", { tid, expect: b.dataset.up });
  else if (act === "gfinish") op("teamFinish", { tid });
  else if (act === "gend") op("gameEnd");
  else if (act === "greset") { if (confirm("Reset this game? Its places and the clock are cleared when you start again.")) op("gameReset"); }
  else if (act === "admit") op("admit", { kid: b.dataset.kid });
  else if (act === "admitall") op("admitAll");
  else if (act === "deny") op("deny", { kid: b.dataset.kid });
  else if (act === "doormode") op("doorMode", { mode: b.dataset.mode });
  else if (act === "ekind") { const ev = S.events.find((x) => x.id === eid); op("eventKind", { eid, kind: ev.kind === "relay" ? "score" : "relay" }); }
  else if (act === "suggest") op("addEvent", { name: b.dataset.name, makeCurrent: false });
  else if (act === "emenu") { openMenu = openMenu === eid ? null : eid; renderScore(); }
  else if (act === "erename") { const ev = S.events.find((x) => x.id === eid); const n = prompt("Event name", ev.name); if (n && n.trim()) op("renameEvent", { eid, name: n }); }
  else if (act === "eup") op("moveEvent", { eid, dir: -1 });
  else if (act === "edown") op("moveEvent", { eid, dir: 1 });
  else if (act === "etoggle") { const ev = S.events.find((x) => x.id === eid); op("eventDone", { eid, done: !ev.done }); }
  else if (act === "eclear") { const ev = S.events.find((x) => x.id === eid); if (confirm(`Clear all points from ${ev.name}?`)) op("clearEvent", { eid }); }
  else if (act === "edel") { const ev = S.events.find((x) => x.id === eid); if (confirm(`Delete ${ev.name} and its points?`)) { openMenu = null; op("removeEvent", { eid }); } }
  else if (act === "rmguest") {
    if (confirm(`Remove ${playerName(S, pid)}?`)) op("removePlayer", { pid });
  } else if (act === "rnteam") {
    const t = S.teams.find((x) => x.id === tid);
    const name = prompt("Team name", t.name);
    if (name && name.trim()) op("renameTeam", { tid, name });
  } else if (act === "color") op("teamColor", { tid, color: b.dataset.color });
  else if (act === "rmteam") op("removeTeam", { tid });
  else if (act === "vopen") op("voteOpen");
  else if (act === "vclose") { if (confirm("Close the voting?")) op("voteClose"); }
  else if (act === "vshow") op("voteShow", { shown: b.dataset.shown === "1" });
  else if (act === "vcrown") { $("#sweater-pid").value = b.dataset.pid; op("sweater", { pid: b.dataset.pid, points: Number($("#sweater-pts").value) || 0 }); }
  else if (act === "vreset") { if (confirm("Throw out these votes and start over?")) op("voteReset"); }
  else if (act === "tshow") op("triviaShow", { qid: b.dataset.qid });
  else if (act === "treveal") op("triviaReveal");
  else if (act === "thide") op("triviaHide");
  else if (act === "ttimer") op("timer", { action: "start", seconds: 30 });
  else if (act === "tdel") { if (confirm("Delete this question?")) op("triviaRemove", { qid: b.dataset.qid }); }
  else if (act === "tmark") op("triviaMark", { pid: b.dataset.pid, ok: !!b.dataset.ok });
  else if (act === "taward") {
    if (!S.current) await op("addEvent", { name: "Trivia", makeCurrent: true });
    if (S.current) op("triviaAward", { eid: S.current });
  }
  else if (act === "tpoint") {
    if (!S.current) await op("addEvent", { name: "Trivia", makeCurrent: true });
    if (S.current) op("points", { eid: S.current, tid, delta: 1 });
  }
});

document.addEventListener("change", (e) => {
  const s = e.target.closest("select[data-act='move']");
  if (s) op("movePlayer", { pid: s.dataset.pid, tid: s.value });
});

$("#undo").addEventListener("click", () => op("undo"));

$("#add-event").addEventListener("submit", async (e) => {
  e.preventDefault();
  const name = $("#event-name").value.trim();
  if (!name) return;
  if (await op("addEvent", { name, makeCurrent: true, kind: $("#event-relay").checked ? "relay" : "score" })) { $("#event-name").value = ""; $("#event-relay").checked = false; }
});

$("#add-guests").addEventListener("submit", async (e) => {
  e.preventDefault();
  const names = $("#guest-names").value;
  if (!names.trim()) return;
  if (await op("addPlayers", { names })) {
    $("#guest-names").value = "";
    if (S.teams.length) toast("Added to the smallest team. Move them below if you like.");
  }
});

$("#draft").addEventListener("click", () => {
  const teams = Number($("#team-count").value);
  const anyPoints = S.events.some((ev) => Object.keys(ev.scores).length);
  if (S.teams.length && !confirm(anyPoints ? "Redraft? Points stay with the team names, but everyone gets reshuffled." : "Reshuffle everyone into new teams?")) return;
  op("draft", { teams });
});
$("#team-count").addEventListener("change", () => { teamCountTouched = true; });
$("#add-team").addEventListener("click", () => op("addTeam"));

$("#trivia-add").addEventListener("submit", async (e) => {
  e.preventDefault();
  const q = $("#trivia-q").value.trim();
  if (!q) return;
  if (await op("triviaAdd", { q, a: $("#trivia-a").value })) { $("#trivia-q").value = ""; $("#trivia-a").value = ""; $("#trivia-q").focus(); }
});
$("#trivia-pack").addEventListener("click", () => op("triviaPack"));

document.querySelectorAll("[data-timer]").forEach((b) => b.addEventListener("click", () => op("timer", { action: "start", seconds: Number(b.dataset.timer) })));
$("#timer-go").addEventListener("click", () => {
  const v = $("#timer-custom").value.trim();
  const m = v.match(/^(\d+):(\d{1,2})$/);
  const seconds = m ? Number(m[1]) * 60 + Number(m[2]) : Number(v);
  if (!seconds || seconds < 1) return toast("Type seconds, like 45 or 1:30", true);
  op("timer", { action: "start", seconds });
});
$("#timer-pause").addEventListener("click", () => { if (S.timer) op("timer", { action: S.timer.pausedAt ? "resume" : "pause" }); });
$("#timer-clear").addEventListener("click", () => op("timer", { action: "clear" }));

$("#roll").addEventListener("click", () => op("roll", { count: Number($("#dice-count").value), sides: Number($("#dice-sides").value), label: $("#dice-label").value }));
document.querySelectorAll("[data-pick]").forEach((b) => b.addEventListener("click", () => op("pick", { what: b.dataset.pick, label: b.dataset.pick === "team" ? "Fate picks a team" : "Fate picks…" })));
$("#clear-dice").addEventListener("click", () => op("clearDice"));
$("#announce").addEventListener("submit", (e) => { e.preventDefault(); op("announce", { text: $("#announce-text").value }); });
$("#announce-clear").addEventListener("click", () => { $("#announce-text").value = ""; op("announce", { text: "" }); });

$("#sweater-go").addEventListener("click", () => {
  const pid = $("#sweater-pid").value;
  if (!pid) return toast("Pick the winner first", true);
  op("sweater", { pid, points: Number($("#sweater-pts").value) || 0 });
});
$("#sweater-clear").addEventListener("click", () => { $("#sweater-pid").value = ""; op("sweater", { pid: null }); });
$("#show-final").addEventListener("click", () => {
  const rows = standings(S);
  const tied = rows.filter((r, i) => rows.some((o, j) => j !== i && o.rank === r.rank)).map((r) => r.team.name);
  if (S.tv !== "final" && !confirm(tied.length ? `${tied.join(" and ")} are tied. Show medals now and let the dice settle it?` : "Show the medals and pick order on the TV now?")) return;
  op("tv", { mode: "final" });
});
$("#show-board").addEventListener("click", () => op("tv", { mode: "board" }));
$("#rolloff").addEventListener("click", () => op("rolloff"));
$("#reorder").addEventListener("click", () => { if (confirm("Shuffle the pick order again?")) op("makeOrder"); });

document.querySelectorAll("[data-copy]").forEach((b) => b.addEventListener("click", async () => {
  const which = b.dataset.copy;
  const text = which === "host" ? links.host() : links[which];
  toast((await copy(text)) ? "Copied" : text);
}));

$("#settings").addEventListener("submit", async (e) => {
  e.preventDefault();
  const title = $("#set-title").value.trim();
  const points = $("#set-places").value.split(/[,\s]+/).filter(Boolean).map(Number).filter((n) => Number.isFinite(n));
  if (title && title !== S.title) await op("title", { title });
  if (points.length && points.join() !== S.placePoints.join()) await op("placePoints", { points });
  toast("Saved");
});

$("#backup").addEventListener("click", () => {
  const blob = new Blob([JSON.stringify({ ...S, totals: totals(S) }, null, 2)], { type: "application/json" });
  const a = document.createElement("a");
  a.href = URL.createObjectURL(blob);
  a.download = `scores-${new Date().toISOString().slice(0, 16).replace(/[:T]/g, "-")}.json`;
  a.click();
});

qrSVG(links.view).then((svg) => { $("#qr-host").innerHTML = svg; });

/* ---------- start ---------- */
let feed = { bump() {} };
async function start() {
  if (!key) return showNoKey();
  try {
    const r = await fetch(`/api/p/${id}/check`, { headers: { "x-host-key": key } });
    if (r.status === 403 || r.status === 404) return showNoKey();
  } catch {}
  $("#app").classList.remove("hidden");
  $("#tabs").classList.remove("hidden");
  setTab(tab);
  // Remember this party on the phone's front page.
  const mine = JSON.parse(localStorage.getItem("tg:parties") || "[]");
  feed = follow(id, (s) => {
    if (!s) return showNoKey();
    S = s;
    render();
    if (!mine.some((p) => p.id === id)) {
      mine.push({ id, title: s.title });
      localStorage.setItem("tg:parties", JSON.stringify(mine.slice(-10)));
    }
  }, 4000);
}
start();
