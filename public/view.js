import { $, esc, partyId, follow, dieHTML, toast } from "/common.js";
import { standings, teamOf, playerName, ordinal } from "/shared.js";

const id = partyId();

let S = null;
const device = localStorage.getItem("tg:device") || (() => {
  const d = Array.from(crypto.getRandomValues(new Uint8Array(12)), (b) => b.toString(16).padStart(2, "0")).join("");
  localStorage.setItem("tg:device", d);
  return d;
})();
const VKEY = `tg:vote:${id}`;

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
    const others = S.players.filter((p) => p.id !== as.value);
    ["#v-1", "#v-2", "#v-3"].forEach((sel, i) => {
      fillSelect($(sel), others, i ? "(optional)" : "Pick someone…");
      if (!$(sel).value && mine && mine.round === v.round && mine.picks[i]) $(sel).value = mine.picks[i];
    });
    $("#v-done").textContent = mine && mine.round === v.round ? "Your vote is in ✓ You can change it until voting closes." : `${v.count} of ${S.players.length} have voted.`;
  } else form.classList.add("hidden");

  const box = $("#vote-results");
  if (v && v.shown && v.results) {
    box.innerHTML = `<div class="card stack"><h2>🧶 Ugliest sweater results</h2><ol class="m0">${v.results.slice(0, 3).map((r) => `<li><b>${esc(playerName(S, r.pid))}</b> · ${r.points} pts</li>`).join("")}</ol></div>`;
  } else box.innerHTML = "";
}
$("#v-as").addEventListener("change", () => S && renderVote());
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

follow(id, (s) => {
  S = s;
  if (!S) { $("#title").textContent = "No party here. Check the link."; return; }
  $("#title").textContent = S.title;
  document.title = S.title;
  const cur = S.events.find((e) => e.id === S.current);
  $("#now").innerHTML = S.announce
    ? `<div class="card"><span class="tag">Announcement</span> <b>${esc(S.announce.text)}</b></div>`
    : cur ? `<div class="card"><span class="tag tag-red">Now playing</span> <b>${esc(cur.name)}</b></div>` : "";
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
}, 3000);

// Local dice: nothing is sent anywhere.
const pocket = $("#pocket");
function show(faces, rolling) {
  const doubles = !rolling && faces.length > 1 && faces.every((f) => f === faces[0]);
  pocket.innerHTML = faces.map((f) => dieHTML(f, 6, rolling ? "rolling" : doubles ? "doubles" : "")).join("") + (doubles ? `<div class="dice-result">Doubles!</div>` : "");
  if (doubles && navigator.vibrate) navigator.vibrate([80, 40, 80]);
}
show([5, 2], false);
$("#proll").addEventListener("click", () => {
  const n = Number($("#pcount").value);
  let t = 0;
  const iv = setInterval(() => {
    t++;
    const faces = Array.from({ length: n }, () => 1 + Math.floor(Math.random() * 6));
    if (t < 6) show(faces, true);
    else { clearInterval(iv); show(faces, false); }
  }, 70);
});
