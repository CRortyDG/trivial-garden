// Trivial Garden: a party scoreboard (trivia.calebs.garden).
//   /                      start a party
//   /p/<id>                anyone's phone: live standings + a dice roller
//   /p/<id>/host#k=<key>   the host's controls (the key never reaches the server in a URL)
//   /p/<id>/tv             the big screen
//   /api/new               make a party (returns id + host key)
//   /api/p/<id>/state      read (public)
//   /api/p/<id>/op         change (host key in a header)
//   /api/p/<id>/knock      a guest asks to join (the host lets them in)
//   /api/p/<id>/turn       a checked-in guest says their team's player is done
import { Party } from "./party.js";

export { Party };

const json = (data, status = 200) =>
  new Response(JSON.stringify(data), { status, headers: { "content-type": "application/json", "cache-control": "no-store" } });

const PAGE_HEADERS = {
  "content-type": "text/html; charset=utf-8",
  "cache-control": "no-store",
  "referrer-policy": "no-referrer",
  "x-content-type-options": "nosniff",
  "content-security-policy":
    "default-src 'self'; connect-src 'self'; img-src 'self' data:; style-src 'self'; script-src 'self'; font-src 'self'; frame-ancestors 'none'; base-uri 'none'",
};

const ID_RE = /^[a-z0-9]{6}$/;
const ALPHA = "abcdefghjkmnpqrstuvwxyz23456789";

function randomId() {
  const b = crypto.getRandomValues(new Uint8Array(6));
  return Array.from(b, (x) => ALPHA[x % ALPHA.length]).join("");
}
function randomKey() {
  const b = crypto.getRandomValues(new Uint8Array(24));
  return btoa(String.fromCharCode(...b)).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
}

async function limited(env, request, bucket) {
  const lim = env[bucket];
  if (!lim) return false;
  const ip = request.headers.get("cf-connecting-ip") || "local";
  const { success } = await lim.limit({ key: ip });
  return !success;
}

async function page(env, request, file) {
  const res = await env.ASSETS.fetch(new URL(file, request.url));
  // Older Safari doesn't count wss: as 'self', so name this host for the live feed.
  const host = new URL(request.url).host;
  const csp = PAGE_HEADERS["content-security-policy"].replace("connect-src 'self'", `connect-src 'self' wss://${host} ws://${host}`);
  return new Response(res.body, { headers: { ...PAGE_HEADERS, "content-security-policy": csp } });
}

const party = (env, id) => env.PARTY.get(env.PARTY.idFromName(id));

export default {
  async fetch(request, env) {
    const url = new URL(request.url);
    const path = url.pathname;

    if (path === "/" || path === "/index.html") return page(env, request, "/home.html");

    const mf = path.match(/^\/p\/([a-z0-9]{6})\/tv\.webmanifest$/);
    if (mf) {
      // Lets "Add to Home Screen" open the TV board without browser bars (iPhone has no page full screen).
      const body = { name: "Trivial Garden leaderboard", short_name: "Leaderboard", start_url: `/p/${mf[1]}/tv`, scope: `/p/${mf[1]}/`,
        display: "fullscreen", orientation: "landscape", background_color: "#0f2a1e", theme_color: "#0f2a1e",
        icons: [{ src: "/icon.svg", sizes: "any", type: "image/svg+xml" }] };
      return new Response(JSON.stringify(body), { headers: { "content-type": "application/manifest+json", "cache-control": "no-store" } });
    }

    let m = path.match(/^\/p\/([a-z0-9]{6})(\/host|\/tv)?\/?$/);
    if (m) {
      const file = m[2] === "/host" ? "/host.html" : m[2] === "/tv" ? "/tv.html" : "/view.html";
      return page(env, request, file);
    }

    if (path === "/api/new" && request.method === "POST") {
      if (await limited(env, request, "NEW_LIMIT")) return json({ error: "Too many new parties from here. Try again in a minute." }, 429);
      let title = "";
      try { title = String((await request.json()).title || ""); } catch {}
      const id = randomId();
      const key = randomKey();
      const r = await party(env, id).fetch("https://party/init", {
        method: "POST",
        body: JSON.stringify({ key, title }),
      });
      if (!r.ok) return json({ error: "Couldn't start a party, try again." }, 500);
      return json({ id, key });
    }

    // The live feed: one WebSocket per screen, handed straight to the party's Durable Object.
    m = path.match(/^\/api\/p\/([^/]+)\/live$/);
    if (m) {
      if (!ID_RE.test(m[1])) return json({ error: "No such party" }, 404);
      if (await limited(env, request, "OP_LIMIT")) return json({ error: "Slow down a little." }, 429);
      return party(env, m[1]).fetch(new Request("https://party/live", request));
    }

    m = path.match(/^\/api\/p\/([^/]+)\/(state|op|check|vote|knock|turn)$/);
    if (m) {
      if (!ID_RE.test(m[1])) return json({ error: "No such party" }, 404);
      if (m[2] !== "state" && (await limited(env, request, "OP_LIMIT"))) return json({ error: "Slow down a little." }, 429);
      return party(env, m[1]).fetch(`https://party/${m[2]}${url.search}`, {
        method: request.method,
        headers: { "x-host-key": request.headers.get("x-host-key") || "", "content-type": "application/json" },
        body: request.method === "POST" ? await request.text() : undefined,
      });
    }

    if (path.startsWith("/api/")) return json({ error: "Not found" }, 404);
    return env.ASSETS.fetch(request);
  },
};
