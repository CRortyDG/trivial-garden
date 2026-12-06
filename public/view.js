import { $, esc, partyId, follow, toast, fmtTime, timerValue } from "/common.js";
import { standings, teamOf, playerName, ordinal } from "/shared.js";

const id = partyId();

let S = null;
const device = localStorage.getItem("tg:device") || (() => {
  const d = Array.from(crypto.getRandomValues(new Uint8Array(12)), (b) => b.toString(16).padStart(2, "0")).join("");
  localStorage.setItem("tg:device", d);
  return d;
})();
const VKEY = `tg:vote:${id}`;

/* ---------- the door: join with your name, the host lets you in ---------- */
const SEAT = `tg:seat:${id}`;
let seat = JSON.parse(localStorage.getItem(SEAT) || "null");
let feedRef = { bump() {} };
const myPid = () => (seat && S && S.seated && S.seated[seat.kid]) || null;

async function knock(name) {
  const token = (seat && seat.token) || Array.from(crypto.getRandomValues(new Uint8Array(18)), (b) => b.toString(16).padStart(2, "0")).join("");
  try {
    const r = await fetch(`/api/p/${id}/knock`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ token, name }) });
    const d = await r.json();
    if (!r.ok) return toast(d.error || "Couldn't knock", true);
    seat = { token, kid: d.kid, name };
    localStorage.setItem(SEAT, JSON.stringify(seat));
    if (d.state) feedRef.bump(d.state);
    renderSeat();
  } catch { toast("No signal, try again", true); }
}

function renderSeat() {
  const box = $("#seat");
  const pid = myPid();
  let key;
  if (pid) key = "in:" + pid + ":" + playerName(S, pid) + ":" + ((teamOf(S, pid) || {}).name || "");
  else if (seat && S.door.some((d) => d.kid === seat.kid)) key = "wait";
  else if (seat) key = "out";
  else key = "join";
  if (box.dataset.key === key) return;
  box.dataset.key = key;
  if (pid) {
    const t = teamOf(S, pid);
    box.innerHTML = `<div class="seat-in${t ? " c-" + esc(t.color) : ""}">✓ You're in as <b>${esc(playerName(S, pid))}</b>${t ? ` · <span class="dot"></span> ${esc(t.name)}` : " · teams coming soon"}</div>`;
  } else if (key === "wait") {
    box.innerHTML = `<div class="card stack"><h2>🚪 Knock knock…</h2><p class="m0">You're at the door as <b>${esc(seat.name)}</b>. The host will let you in.</p></div>`;
  } else {
    box.innerHTML = `<form class="card stack" id="join">
      <h2>${key === "out" ? "The host didn't let you in" : "🎄 Join the game"}</h2>
      <p class="muted m0">${key === "out" ? "Check your name and knock again." : "Put your name in so you land on a team and can tap <b>Done</b> during relays."}</p>
      <div class="row"><input id="join-name" class="input grow" maxlength="30" placeholder="Your name" autocomplete="given-name" value="${esc((seat && seat.name) || "")}"><button class="btn btn-go" type="submit">Knock</button></div>
    </form>`;
  }
}
document.addEventListener("submit", (e) => {
  if (e.target.id !== "join") return;
  e.preventDefault();
  const name = $("#join-name").value.trim();
  if (!name) return toast("Type your name", true);
  knock(name);
});

/* ---------- the game card: who's up for your team, and a Done button ---------- */
function renderGame() {
  const box = $("#game");
  const cur = S.events.find((e) => e.id === S.current);
  const g = cur && S.game && S.game.eid === cur.id ? S.game : null;
  const pid = myPid();
  const t = pid && teamOf(S, pid);
  const run = g && t && g.teams[t.id];
  const key = JSON.stringify([cur && cur.id, cur && cur.name, g && [g.id, g.endAt], run, pid, t && t.name]);
  if (box.dataset.key === key) return;
  box.dataset.key = key;
  if (!cur) { box.innerHTML = ""; return; }
  let body = "";
  if (!g) body = `<p class="m0">${cur.kind === "relay" ? "Get ready! Your first player gets picked when the host hits start." : (S.trivia && S.trivia.showing ? "Answer below. The host gives points to every team that gets it." : "The host keeps score. Watch the TV!")}</p>`;
  else if (run && run.timeUp) body = `<div class="big-done">⏰ Time's up! ${esc(t.name)} got through ${run.done.length} of ${run.turns} turns: <b>${ordinal(run.place)}</b></div>`;
  else if (run && run.finishedAt) body = `<div class="big-done">🏁 ${esc(t.name)} finished <b>${ordinal(run.place)}</b> in ${fmtTime((run.ms != null ? run.ms : run.finishedAt - g.startAt) / 1000, true)}</div>`;
  else if (g.relay && run && run.up && !g.endAt) {
    const me = run.up === pid;
    body = `<div class="g-phone"><div class="kicker">${run.done.length ? "Up now" : "First up"} · turn ${run.done.length + 1} of ${run.turns}</div>
      <div class="g-phone-up">${me ? "It's you! Go!" : esc(playerName(S, run.up))}</div>
      <button class="btn btn-go btn-big" data-turn="${esc(run.up)}" type="button">✓ ${me ? "I'm" : esc(playerName(S, run.up)) + " is"} done</button>
      <p class="muted m0">Tap when the turn is over. The next player is picked at random.</p></div>`;
  } else if (g.relay && !t) body = `<p class="m0">${pid ? "You're not on a team yet. Ask the host." : "Join the game above to get your team's Done button."}</p>`;
  else body = `<p class="m0">${g.endAt ? "That's the game!" : "Go go go!"}</p>`;
  box.innerHTML = `<div class="card stack game-card"><div class="row"><div class="grow"><span class="tag tag-red">${g ? (g.endAt ? "Finished" : "Now playing") : cur.kind === "relay" ? "Up next" : "Now playing"}</span><h2>${esc(cur.name)}</h2></div><div class="phone-clock" id="pclock"></div></div>${body}</div>`;
  tickClock();
}
function tickClock() {
  const el = document.getElementById("pclock");
  if (!el || !S) return;
  const t = S.timer;
  el.textContent = t ? fmtTime(timerValue(t), !t.seconds) : "";
}
setInterval(tickClock, 500);
let turning = false;
document.addEventListener("click", async (e) => {
  const b = e.target.closest("[data-turn]");
  if (!b || turning) return;
  turning = true;
  b.disabled = true;
  try {
    const r = await fetch(`/api/p/${id}/turn`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ token: seat && seat.token, expect: b.dataset.turn }) });
    const d = await r.json().catch(() => ({}));
    if (d.state) feedRef.bump(d.state);
    if (!r.ok) toast(d.error || "Couldn't do that", true);
    else if (navigator.vibrate) navigator.vibrate(60);
  } catch { toast("No signal, tap again", true); b.disabled = false; }
  turning = false;
});

function fillSelect(sel, opts, blank) {
  const keep = sel.value;
  sel.innerHTML = `<option value="">${blank}</option>` + opts.map((p) => `<option value="${p.id}">${esc(p.name)}</option>`).join("");
  if (opts.some((p) => p.id === keep)) sel.value = keep;
}

function renderVote() {
  const v = S.vote;
  const form = $("#vote");
  const mine = JSON.parse(localStorage.getItem(VKEY) || "null");
  if (v && v.open) {
    form.classList.remove("hidden");
    const as = $("#v-as");
    if (!as.value && mine && mine.round === v.round) as.value = mine.as;
    fillSelect(as, S.players, "Pick your name…");
    if (!as.value && mine && mine.round === v.round) as.value = mine.as;
    if (!as.value && myPid()) as.value = myPid();
    const others = S.players.filter((p) => p.id !== as.value);
    const sels = ["#v-1", "#v-2", "#v-3"];
    sels.forEach((sel, i) => {
      const taken = new Set(sels.filter((x, j) => j !== i).map((x) => $(x).value).filter(Boolean));
      fillSelect($(sel), others.filter((p) => !taken.has(p.id)), i ? "(optional)" : "Pick someone…");
      if (!$(sel).value && mine && mine.round === v.round && mine.picks[i]) $(sel).value = mine.picks[i];
    });
    $("#v-done").textContent = mine && mine.round === v.round ? "Your vote is in ✓ You can change it until voting closes." : `${v.count} of ${S.players.length} have voted.`;
  } else form.classList.add("hidden");

  const box = $("#vote-results");
  if (v && v.shown && v.results) {
    box.innerHTML = `<div class="card stack"><h2>🧶 Ugliest sweater results</h2><ol class="m0">${v.results.slice(0, 3).map((r) => `<li><b>${esc(playerName(S, r.pid))}</b> · ${r.points} pts</li>`).join("")}</ol></div>`;
  } else box.innerHTML = "";
}
["#v-as", "#v-1", "#v-2", "#v-3"].forEach((sel) => $(sel).addEventListener("change", () => S && renderVote()));
$("#vote").addEventListener("submit", async (e) => {
  e.preventDefault();
  const as = $("#v-as").value;
  const picks = ["#v-1", "#v-2", "#v-3"].map((s) => $(s).value).filter(Boolean);
  if (!as) return toast("Pick your own name first", true);
  if (!picks.length) return toast("Pick at least one sweater", true);
  try {
    const r = await fetch(`/api/p/${id}/vote`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ device, as, picks }) });
    const d = await r.json();
    if (!r.ok) return toast(d.error || "Couldn't send that", true);
    localStorage.setItem(VKEY, JSON.stringify({ round: S.vote.round, as, picks }));
    toast("Vote sent ✓");
    renderVote();
  } catch { toast("No signal, try again", true); }
});

feedRef = follow(id, (s) => {
  S = s;
  if (!S) { $("#title").textContent = "No party here. Check the code."; return; }
  S.door = S.door || [];
  S.seated = S.seated || {};
  renderSeat();
  renderGame();
  renderAnswer();
  $("#title").textContent = S.title;
  document.title = S.title;
  const cur = S.events.find((e) => e.id === S.current);
  $("#now").innerHTML = S.announce
    ? `<div class="card"><span class="tag">Announcement</span> <b>${esc(S.announce.text)}</b></div>`
    : "";
  const sh = S.trivia && S.trivia.showing;
  const q = sh && S.trivia.questions.find((x) => x.id === sh.qid);
  if (q) $("#now").innerHTML += `<div class="card stack"><span class="tag tag-red">Trivia · question ${sh.n}</span><h2>${esc(q.q)}</h2>${sh.revealed ? `<div class="answer-peek"><b>Answer:</b> ${esc(q.a)}</div>` : ""}</div>`;
  const rows = standings(S);
  $("#standings").innerHTML = rows.length
    ? rows.map((r) => `<div class="stand-row c-${esc(r.team.color)}"><div class="rk">${rows.some((x) => x.total) ? ordinal(r.rank) : "–"}</div><div><div class="tn">${esc(r.team.name)}</div><div class="who">${esc(r.team.players.map((p) => playerName(S, p)).join(" · "))}</div></div><div class="tot">${r.total}</div></div>`).join("")
    : `<p class="muted">Teams haven't been drafted yet.</p>`;
  renderVote();
  $("#sweater").innerHTML = S.sweater && S.sweater.pid ? `<div class="card">🧶 <b>Ugliest Sweater:</b> ${esc(playerName(S, S.sweater.pid))}</div>` : "";
  $("#final").innerHTML = S.tv === "final" && S.order
    ? `<div class="card stack"><h2>🎁 Gift pick order</h2><ol class="order-list">${S.order.map((o) => `<li>${esc(playerName(S, o.pid))}</li>`).join("")}</ol></div>`
    : "";
}, 2000);

/* ---------- trivia: everyone answers from their phone ---------- */
const AKEY = `tg:ans:${id}`;
let mine = JSON.parse(localStorage.getItem(AKEY) || "{}");
function renderAnswer() {
  const box = $("#tq");
  const sh = S.trivia && S.trivia.showing;
  const pid = myPid();
  const q = sh && S.trivia.questions.find((x) => x.id === sh.qid);
  const row = sh && sh.answers && pid && sh.answers.find((x) => x.pid === pid);
  const sent = q && mine[q.id];
  const n = sh ? (sh.answered || []).length : 0;
  const key = !q ? "" : [q.id, sh.revealed, pid || "", sent || "", row ? row.ok : "", n, box.dataset.editing || ""].join("|");
  if (box.dataset.key === key) return;
  // Don't wipe what someone is typing.
  if (box.querySelector("#ans-in") && document.activeElement === box.querySelector("#ans-in") && q && !sh.revealed && box.dataset.qid === q.id) return;
  box.dataset.key = key;
  box.dataset.qid = q ? q.id : "";
  if (!q) { box.innerHTML = ""; return; }
  const count = `<span class="muted">${n} answer${n === 1 ? "" : "s"} in</span>`;
  if (!pid) { box.innerHTML = `<div class="card"><p class="m0">Join the game above to answer trivia from your phone.</p></div>`; return; }
  if (sh.revealed) {
    box.innerHTML = `<div class="card stack"><div class="kicker">Your answer</div>${sent ? `<h2 class="m0">${esc(sent)}</h2>` : `<p class="m0 muted">You didn't answer this one.</p>`}${row ? `<p class="m0"><b>${row.ok ? "✅ You got it!" : "❌ Not quite"}</b></p>` : ""}</div>`;
    return;
  }
  if (sent && box.dataset.editing !== q.id) {
    box.innerHTML = `<div class="card stack"><div class="kicker">Your answer · ${count}</div><h2 class="m0">${esc(sent)}</h2><button class="btn" type="button" data-ans-edit>Change it</button></div>`;
    return;
  }
  box.innerHTML = `<form class="card stack" id="ans"><div class="kicker">Your answer · ${count}</div>
    <div class="row"><input id="ans-in" class="input grow" maxlength="80" autocomplete="off" placeholder="Type your answer" value="${esc(sent || "")}"><button class="btn btn-go" type="submit">Send</button></div></form>`;
}
document.addEventListener("click", (e) => {
  if (!e.target.closest("[data-ans-edit]")) return;
  const box = $("#tq");
  box.dataset.editing = box.dataset.qid;
  renderAnswer();
  const i = $("#ans-in");
  if (i) i.focus();
});
document.addEventListener("submit", async (e) => {
  if (e.target.id !== "ans") return;
  e.preventDefault();
  const box = $("#tq");
  const qid = box.dataset.qid;
  const a = $("#ans-in").value.trim();
  if (!a) return toast("Type an answer", true);
  try {
    const r = await fetch(`/api/p/${id}/answer`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ token: seat && seat.token, qid, a }) });
    const d = await r.json().catch(() => ({}));
    if (!r.ok) { toast(d.error || "Couldn't send", true); if (d.state) feedRef.bump(d.state); return; }
    mine = { [qid]: d.a };
    localStorage.setItem(AKEY, JSON.stringify(mine));
    box.dataset.editing = "";
    $("#ans-in").blur();
    toast("Answer sent ✓");
    if (d.state) feedRef.bump(d.state);
    renderAnswer();
  } catch { toast("No signal, try again", true); }
});
