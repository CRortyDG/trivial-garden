import { $, esc, toast } from "/common.js";

const mine = JSON.parse(localStorage.getItem("tg:parties") || "[]");
if (mine.length) {
  $("#mine").classList.remove("hidden");
  $("#mine-list").innerHTML = mine
    .slice(-5)
    .reverse()
    .map((p) => `<div class="row"><b class="grow">${esc(p.title)}</b><a class="btn btn-sm btn-go" href="/p/${esc(p.id)}/host">Host</a><a class="btn btn-sm" href="/p/${esc(p.id)}/tv">TV</a></div>`)
    .join("");
}

$("#new").addEventListener("submit", async (e) => {
  e.preventDefault();
  const btn = e.submitter || $("#new button");
  btn.disabled = true;
  try {
    const title = $("#title").value.trim();
    const r = await fetch("/api/new", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ title }) });
    const d = await r.json();
    if (!r.ok) throw new Error(d.error || "Couldn't start it");
    localStorage.setItem("tg:key:" + d.id, d.key);
    mine.push({ id: d.id, title: title || "Party" });
    localStorage.setItem("tg:parties", JSON.stringify(mine.slice(-10)));
    location.href = `/p/${d.id}/host#k=${d.key}`;
  } catch (err) {
    toast(err.message, true);
    btn.disabled = false;
  }
});

// Join with the code shown on the TV.
$("#join").addEventListener("submit", (e) => {
  e.preventDefault();
  const code = $("#code").value.trim().toLowerCase().replace(/[^a-z0-9]/g, "");
  if (!/^[a-z0-9]{6}$/.test(code)) return toast("Party codes are 6 letters and numbers", true);
  location.href = `/p/${code}`;
});
