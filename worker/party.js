// One Durable Object per party. Holds the whole scoreboard as one small JSON value,
// plus the last 40 versions so the host can undo.
import { DurableObject } from "cloudflare:workers";
import { apply, blankState } from "./ops.js";

const json = (data, status = 200) =>
  new Response(JSON.stringify(data), { status, headers: { "content-type": "application/json", "cache-control": "no-store", "x-now": String(Date.now()) } });

async function sha256(s) {
  const d = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(s));
  return Array.from(new Uint8Array(d), (b) => b.toString(16).padStart(2, "0")).join("");
}

function sameKey(a, b) {
  if (a.length !== b.length) return false;
  let x = 0;
  for (let i = 0; i < a.length; i++) x |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return x === 0;
}

const HISTORY = 40;

export class Party extends DurableObject {
  constructor(ctx, env) {
    super(ctx, env);
    this.state = null;
    this.ctx.blockConcurrencyWhile(async () => {
      this.state = (await this.ctx.storage.get("state")) || null;
    });
  }

  async fetch(request) {
    const url = new URL(request.url);
    const what = url.pathname.slice(1);

    if (what === "init") {
      if (this.state) return json({ error: "exists" }, 409);
      const { key, title } = await request.json();
      const s = blankState(title);
      s.created = Date.now();
      await this.ctx.storage.put({ state: s, keyHash: await sha256(key), history: [] });
      this.state = s;
      return json({ ok: true });
    }

    if (!this.state) return json({ error: "No such party" }, 404);

    if (what === "vote" && request.method === "POST") return this.castVote(request);

    if (what === "state") {
      const since = Number(url.searchParams.get("rev"));
      if (url.searchParams.has("rev") && since === this.state.rev) return new Response(null, { status: 204, headers: { "cache-control": "no-store", "x-now": String(Date.now()) } });
      return json(this.state);
    }

    // Everything below needs the host key.
    const given = request.headers.get("x-host-key") || "";
    const want = await this.ctx.storage.get("keyHash");
    if (!given || !want || !sameKey(await sha256(given), want)) return json({ error: "That's not the host link for this party." }, 403);

    if (what === "check") return json({ ok: true, state: this.state });

    if (what === "op" && request.method === "POST") {
      let op;
      try { op = await request.json(); } catch { return json({ error: "Bad request" }, 400); }
      const history = (await this.ctx.storage.get("history")) || [];
      let next;
      if (op.type === "undo") {
        const back = history.pop();
        if (!back) return json({ error: "Nothing to undo", state: this.state }, 400);
        next = { ...back, rev: this.state.rev + 1, feed: this.state.feed };
      } else {
        if (op.type === "voteClose") op._votes = (await this.ctx.storage.get("votes")) || {};
        else delete op._votes;
        if (op.type === "voteOpen") await this.ctx.storage.put("votes", {});
        try {
          next = apply(this.state, op);
        } catch (e) {
          return json({ error: e.message || "Couldn't do that", state: this.state }, 400);
        }
        next.rev = this.state.rev + 1;
        // Dice rolls and screen switches aren't worth an undo step.
        if (!["roll", "pick", "clearDice", "announce", "timer"].includes(op.type)) {
          history.push(this.state);
          if (history.length > HISTORY) history.splice(0, history.length - HISTORY);
        }
      }
      next.updated = Date.now();
      await this.ctx.storage.put({ state: next, history });
      this.state = next;
      return json({ ok: true, state: next });
    }

    return json({ error: "Not found" }, 404);
  }

  // Guests' ugly sweater votes: one per phone and one per guest name; voting again from the same phone replaces it.
  // Kept out of the public state so nobody can see who voted for whom.
  async castVote(request) {
    const s = this.state;
    if (!s.vote || !s.vote.open) return json({ error: "Voting is closed." }, 400);
    let body;
    try { body = await request.json(); } catch { return json({ error: "Bad request" }, 400); }
    const device = String(body.device || "").slice(0, 40);
    const as = String(body.as || "");
    const ids = new Set(s.players.map((p) => p.id));
    const picks = (Array.isArray(body.picks) ? body.picks : []).map(String).filter((p) => ids.has(p)).slice(0, 3);
    if (device.length < 10) return json({ error: "Bad request" }, 400);
    if (!ids.has(as)) return json({ error: "Pick your own name first." }, 400);
    if (!picks.length) return json({ error: "Pick at least one sweater." }, 400);
    if (new Set(picks).size !== picks.length) return json({ error: "Pick three different people." }, 400);
    if (picks.includes(as)) return json({ error: "No voting for yourself!" }, 400);
    const votes = (await this.ctx.storage.get("votes")) || {};
    if (Object.entries(votes).some(([k, v]) => v.as === as && k !== device)) {
      const who = s.players.find((p) => p.id === as).name;
      return json({ error: `Someone already voted as ${who}. Ask the host if that wasn't you.` }, 400);
    }
    if (!votes[device] && Object.keys(votes).length >= 300) return json({ error: "Too many votes." }, 400);
    votes[device] = { as, picks, at: Date.now() };
    const count = Object.keys(votes).length;
    const next = { ...s, vote: { ...s.vote, count }, rev: s.rev + 1, updated: Date.now() };
    await this.ctx.storage.put({ votes, state: next });
    this.state = next;
    return json({ ok: true, count });
  }
}
