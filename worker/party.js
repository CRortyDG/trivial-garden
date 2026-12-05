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
        try {
          next = apply(this.state, op);
        } catch (e) {
          return json({ error: e.message || "Couldn't do that", state: this.state }, 400);
        }
        next.rev = this.state.rev + 1;
        // Dice rolls and screen switches aren't worth an undo step.
        if (!["roll", "pick", "clearDice", "announce"].includes(op.type)) {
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
}
