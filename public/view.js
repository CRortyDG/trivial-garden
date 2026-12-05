import { $, esc, partyId, follow, dieHTML } from "/common.js";
import { standings, teamOf, playerName, ordinal } from "/shared.js";

const id = partyId();

follow(id, (S) => {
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
    ? rows.map((r) => `<div class="stand-row c-${esc(r.team.color)}"><div class="rk">${ordinal(r.rank)}</div><div><div class="tn">${esc(r.team.name)}</div><div class="who">${esc(r.team.players.map((p) => playerName(S, p)).join(" · "))}</div></div><div class="tot">${r.total}</div></div>`).join("")
    : `<p class="muted">Teams haven't been drafted yet.</p>`;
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
