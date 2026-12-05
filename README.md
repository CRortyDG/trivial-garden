# Trivial Garden

A party scoreboard at trivia.calebs.garden. One Cloudflare Worker, one Durable Object per party, no build step, no accounts.

- `/` start a party (you get a host link, a TV link, a guest link)
- `/p/<id>/host#k=<key>` the host's phone: guests, random team draft, events (add any on the fly), 1st/2nd/3rd or +/- points, undo, dice and "fate picks" on the TV, banner, Ugliest Sweater, medals + white elephant pick order, backup download
- `/p/<id>/tv` the big screen: live leaderboard, draft reveal, dice, podium
- `/p/<id>` guests' phones: standings + pocket dice

The host key only travels in the `#` part of the link and an `x-host-key` header; the server keeps its SHA-256. The whole scoreboard is one small JSON value saved on every change, with the last 40 versions kept for undo. Pages poll every 1.5–4 s (a 204 when nothing changed).

```
npm install
npm test         # scoring rules
npm run dev      # http://localhost:8788
```

Deploy: Cloudflare Workers Builds from this repo (Worker name `trivial-garden`), then add the custom domain `trivia.calebs.garden` under the Worker's Domains & Routes. Fonts: Fraunces and Archivo (SIL OFL), served from this site.
