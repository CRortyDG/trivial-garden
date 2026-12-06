// Every change the host can make. Pure: apply(state, op, rand) -> new state or throws.
import { TEAM_COLORS, TEAM_NAMES, standings, teamOf, playerName, ordinal } from "../public/shared.js";

// kind "relay": everyone on a team takes a turn, in a random order revealed one at a time.
// kind "score": plain event, the host taps places/points (a game clock still runs on the TV).
export const DEFAULT_EVENTS = [["Wrapping relay", "relay"], ["Cookie face", "relay"], ["Saran wrap ball", "score"]];

export function blankState(title) {
  return {
    v: 1,
    rev: 0,
    title: clean(title, 80) || "The First Annual Isthmus Invitational",
    players: [],
    teams: [],
    draftId: 0,
    events: DEFAULT_EVENTS.map(([name, kind], i) => ({ id: "e" + (i + 1), name, kind, scores: {}, done: false })),
    nextId: 10,
    current: null,
    placePoints: [5, 3, 2, 1],
    sweater: null,
    dice: null,
    tv: "board",
    announce: null,
    order: null,
    tiebreak: null,
    feed: [],
    timer: null,
    trivia: { questions: [], showing: null },
    // The door: guests join from their phone with the party code, the host lets them in.
    door: [],
    seated: {},
    doorMode: "ask",
    game: null,
  };
}

// A starter pack the host can load with one tap (then edit or delete).
export const TRIVIA_PACK = [
  ["Madison sits on an isthmus between which two lakes?", "Mendota and Monona"],
  ["What's the name of the gold statue on top of the State Capitol dome?", "\"Wisconsin\""],
  ["Which state grows the most cranberries?", "Wisconsin"],
  ["A Tom & Jerry batter is mostly made of which two things?", "Eggs and sugar"],
  ["In Home Alone, where is the McCallister family flying to?", "Paris"],
  ["What town does the Grinch steal Christmas from?", "Whoville"],
  ["Counting Marley, how many ghosts visit Scrooge?", "Four"],
  ["Who wrote A Christmas Carol?", "Charles Dickens"],
  ["In A Christmas Story, what does Ralphie want for Christmas?", "A Red Ryder BB gun"],
  ["In Elf, what are the four main food groups?", "Candy, candy canes, candy corn and syrup"],
  ["What's the name of the building in Die Hard?", "Nakatomi Plaza"],
  ["What is the best-selling single of all time?", "White Christmas (Bing Crosby)"],
  ["What year did All I Want for Christmas Is You come out?", "1994"],
  ["On the 8th day of Christmas, what did my true love give to me?", "Eight maids a-milking"],
  ["Add up every gift in The Twelve Days of Christmas. How many?", "364"],
  ["What is Rudolph's dad's name?", "Donner"],
  ["What's Frosty the Snowman's nose made of?", "A button"],
  ["How many nights does Hanukkah last?", "Eight"],
  ["How many days does Kwanzaa last?", "Seven"],
  ["How many points (or sides) does a snowflake have?", "Six"],
  ["Which country gave us the modern Christmas tree tradition?", "Germany"],
  ["What colour is the Grinch?", "Green"],
];

const MAX_PLAYERS = 60;
const MAX_DOOR = 30;
const MAX_TEAMS = 10;
const MAX_EVENTS = 40;

const NUMS = { zero: 0, one: 1, two: 2, three: 3, four: 4, five: 5, six: 6, seven: 7, eight: 8, nine: 9, ten: 10, eleven: 11, twelve: 12 };
const norm = (t) => String(t || "").toLowerCase().normalize("NFKD").replace(/[\u0300-\u036f]/g, "")
  .replace(/[^a-z0-9 ]+/g, " ").split(/\s+/).filter((w) => w && !["the", "a", "an", "and", "of"].includes(w))
  .map((w) => (w in NUMS ? String(NUMS[w]) : w)).join(" ");
// A guess at whether a typed answer is right. The host can flip it either way.
export function answerMatches(given, want) {
  const g = norm(given), w = norm(want);
  if (!g || !w) return false;
  if (g === w) return true;
  if (g.length >= 3 && (w.includes(g) || g.includes(w))) return true;
  const key = w.split(" ").filter((x) => x.length >= 4 || /^\d+$/.test(x));
  return key.length > 0 && key.every((x) => g.split(" ").includes(x));
}

export function clean(s, max = 40) {
  return String(s ?? "").replace(/[\u0000-\u001f\u007f]/g, " ").replace(/\s+/g, " ").trim().slice(0, max);
}

const fail = (msg) => { throw new Error(msg); };
const int = (n, lo, hi) => {
  const x = Math.round(Number(n));
  if (!Number.isFinite(x)) fail("Not a number");
  return Math.max(lo, Math.min(hi, x));
};

function newId(s, prefix) {
  s.nextId += 1;
  return prefix + s.nextId;
}

function feed(s, text) {
  s.feed.push({ id: s.rev + 1 + "-" + s.feed.length, text, at: Date.now() });
  if (s.feed.length > 20) s.feed = s.feed.slice(-20);
}

function shuffle(arr, rand) {
  const a = arr.slice();
  for (let i = a.length - 1; i > 0; i--) {
    const j = Math.floor(rand() * (i + 1));
    [a[i], a[j]] = [a[j], a[i]];
  }
  return a;
}

const getTeam = (s, tid) => s.teams.find((t) => t.id === tid) || fail("No such team");
const getEvent = (s, eid) => s.events.find((e) => e.id === eid) || fail("No such event");
const getPlayer = (s, pid) => s.players.find((p) => p.id === pid) || fail("No such guest");

function makeTeam(s, rand) {
  const used = new Set(s.teams.map((t) => t.name));
  const usedC = new Set(s.teams.map((t) => t.color));
  const names = shuffle(TEAM_NAMES.filter((n) => !used.has(n)), rand);
  const color = TEAM_COLORS.find((c) => !usedC.has(c)) || TEAM_COLORS[s.teams.length % TEAM_COLORS.length];
  return { id: newId(s, "t"), name: names[0] || "Team " + (s.teams.length + 1), color, players: [] };
}

const mmss = (ms) => { const t = Math.max(0, Math.round(ms / 1000)); return Math.floor(t / 60) + ":" + String(t % 60).padStart(2, "0"); };

function setPlace(s, e, tm, place) {
  const after = place ? Number(s.placePoints[place - 1] || 0) : 0;
  if (after) e.scores[tm.id] = after;
  else delete e.scores[tm.id];
  e.places = e.places || {};
  if (place) e.places[tm.id] = place;
  else delete e.places[tm.id];
  return after;
}

// Put a new guest on the smallest team once teams exist (the host can move them).
function seatOnTeam(s, pid) {
  if (!s.teams.length) return;
  const small = s.teams.slice().sort((a, b) => a.players.length - b.players.length)[0];
  small.players.push(pid);
}

// Let a guest in from the door: claims a typed-in guest with the same name, or adds them.
function admit(s, kid) {
  const d = s.door.find((x) => x.kid === kid) || fail("They're not at the door any more");
  s.door = s.door.filter((x) => x !== d);
  const taken = new Set(Object.values(s.seated));
  let p = s.players.find((x) => x.name.toLowerCase() === d.name.toLowerCase() && !taken.has(x.id));
  if (!p) {
    if (s.players.length >= MAX_PLAYERS) fail("That's a lot of guests. Max " + MAX_PLAYERS);
    let name = d.name;
    for (let n = 2; s.players.some((x) => x.name.toLowerCase() === name.toLowerCase()); n++) name = d.name.slice(0, 26) + " " + n;
    p = { id: newId(s, "p"), name };
    s.players.push(p);
    seatOnTeam(s, p.id);
  }
  s.seated[kid] = p.id;
  feed(s, p.name + " is here!");
  return p;
}

// The next player up for a relay team: someone who hasn't gone yet, at random.
// Smaller teams keep going (a random teammate goes again, never twice in a row) so every team takes the same number of turns.
function nextUp(team, run, rand) {
  const left = team.players.filter((pid) => !run.done.includes(pid));
  if (left.length) return left[Math.floor(rand() * left.length)];
  const last = run.done[run.done.length - 1];
  const pool = team.players.length > 1 ? team.players.filter((pid) => pid !== last) : team.players;
  return pool.length ? pool[Math.floor(rand() * pool.length)] : null;
}

// Time on the party clock (the one timer the Timer tab controls), so a pause counts.
function clockMs(s, now) {
  const t = s.timer;
  if (t) return Math.max(0, (t.pausedAt || now) - t.startAt);
  return s.game ? now - s.game.startAt : 0;
}
function pauseClock(s, now) {
  if (s.timer && !s.timer.pausedAt) s.timer.pausedAt = now;
}

// Leaving a game (Done, or switching events): its clock goes too, so it doesn't follow you onto the next screen.
function dropGame(s) {
  if (s.game && s.game.startAt) s.timer = null;
  s.game = null;
}

// Time's up on a relay: teams still going are ranked by how many turns they got through (ties share a place).
function rankUnfinished(s, now) {
  const g = s.game;
  const e = s.events.find((x) => x.id === g.eid);
  const left = s.teams.filter((t) => g.teams[t.id] && !g.teams[t.id].finishedAt && !g.teams[t.id].place);
  left.sort((a, b) => g.teams[b.id].done.length - g.teams[a.id].done.length);
  let place = Object.values(g.teams).filter((r) => r.place).length;
  let prev = null;
  left.forEach((tm, i) => {
    const run = g.teams[tm.id];
    if (prev === null || run.done.length !== prev) place = Object.values(g.teams).filter((r) => r.place).length + 1;
    prev = run.done.length;
    run.place = place;
    run.timeUp = true;
    run.up = null;
    if (e) setPlace(s, e, tm, place);
  });
  if (left.length) feed(s, "Time! Teams still going are ranked by turns done");
}

function finishTeam(s, tm, now) {
  const g = s.game;
  const run = g.teams[tm.id];
  if (!run || run.finishedAt) return;
  run.finishedAt = now;
  run.ms = clockMs(s, now);
  run.up = null;
  const place = Object.values(g.teams).filter((r) => r.place).length + 1;
  run.place = place;
  const e = s.events.find((x) => x.id === g.eid);
  let pts = 0;
  if (e) pts = setPlace(s, e, tm, place);
  feed(s, tm.name + " finished " + ordinal(place) + " in " + mmss(run.ms) + (pts ? " (+" + pts + ")" : ""));
  if (s.teams.every((t) => !g.teams[t.id] || g.teams[t.id].finishedAt)) { g.endAt = now; pauseClock(s, now); }
}

export function apply(prev, op, rand = Math.random) {
  const s = structuredClone(prev);
  s.trivia = s.trivia || { questions: [], showing: null };
  s.door = s.door || [];
  s.seated = s.seated || {};
  if (!s.doorMode) s.doorMode = "ask";
  if (s.game === undefined) s.game = null;
  const t = op && op.type;
  switch (t) {
    case "title":
      s.title = clean(op.title, 80) || s.title;
      break;

    case "addPlayers": {
      const names = String(op.names || "").split(/[\n,]+/).map((n) => clean(n, 30)).filter(Boolean);
      const have = new Set(s.players.map((p) => p.name.toLowerCase()));
      for (const n of names) {
        if (have.has(n.toLowerCase())) continue;
        if (s.players.length >= MAX_PLAYERS) fail("That's a lot of guests. Max " + MAX_PLAYERS);
        have.add(n.toLowerCase());
        const p = { id: newId(s, "p"), name: n };
        s.players.push(p);
        // Latecomer after the draft: put them on the smallest team (host can move them).
        if (op.autoTeam !== false) seatOnTeam(s, p.id);
      }
      break;
    }

    case "renamePlayer":
      getPlayer(s, op.pid).name = clean(op.name, 30) || fail("Name needed");
      break;

    case "removePlayer":
      getPlayer(s, op.pid);
      s.players = s.players.filter((p) => p.id !== op.pid);
      for (const tm of s.teams) tm.players = tm.players.filter((x) => x !== op.pid);
      if (s.sweater && s.sweater.pid === op.pid) s.sweater = null;
      for (const [k, v] of Object.entries(s.seated)) if (v === op.pid) delete s.seated[k];
      if (s.game) {
        for (const tm of s.teams) {
          const run = s.game.teams[tm.id];
          if (run && run.up === op.pid) run.up = nextUp(tm, run, rand);
        }
      }
      break;

    case "draft": {
      const n = int(op.teams, 2, MAX_TEAMS);
      if (s.players.length < n) fail("Need at least " + n + " guests for " + n + " teams");
      while (s.teams.length < n) s.teams.push(makeTeam(s, rand));
      // Keep the first n teams (names the host may have edited); drop extras only if they have no points.
      const extra = s.teams.slice(n);
      for (const tm of extra) {
        if (s.events.some((e) => Number(e.scores[tm.id]))) fail(tm.name + " already has points. Undo those first.");
      }
      s.teams = s.teams.slice(0, n);
      for (const e of s.events) for (const tm of extra) delete e.scores[tm.id];
      for (const tm of s.teams) tm.players = [];
      const order = shuffle(s.players.map((p) => p.id), rand);
      // Deal like cards, starting from a random team so team 1 isn't always the biggest.
      const start = Math.floor(rand() * n);
      order.forEach((pid, i) => s.teams[(start + i) % n].players.push(pid));
      s.draftId += 1;
      s.draftOrder = order;
      s.tv = "draft";
      s.order = null;
      s.tiebreak = null;
      feed(s, "Teams are drafted!");
      break;
    }

    case "addTeam":
      if (s.teams.length >= MAX_TEAMS) fail("Max " + MAX_TEAMS + " teams");
      s.teams.push(makeTeam(s, rand));
      break;

    case "removeTeam": {
      const tm = getTeam(s, op.tid);
      if (tm.players.length) fail("Move everyone off the team first");
      s.teams = s.teams.filter((x) => x.id !== tm.id);
      for (const e of s.events) delete e.scores[tm.id];
      break;
    }

    case "renameTeam":
      getTeam(s, op.tid).name = clean(op.name, 32) || fail("Name needed");
      break;

    case "teamColor": {
      const tm = getTeam(s, op.tid);
      if (!TEAM_COLORS.includes(op.color)) fail("Unknown colour");
      tm.color = op.color;
      break;
    }

    case "movePlayer": {
      getPlayer(s, op.pid);
      const to = getTeam(s, op.tid);
      for (const tm of s.teams) tm.players = tm.players.filter((x) => x !== op.pid);
      to.players.push(op.pid);
      break;
    }

    case "addEvent": {
      if (s.events.length >= MAX_EVENTS) fail("Max " + MAX_EVENTS + " events");
      const name = clean(op.name, 40) || fail("Give the event a name");
      const e = { id: newId(s, "e"), name, kind: op.kind === "relay" ? "relay" : "score", scores: {}, done: false };
      s.events.push(e);
      if (op.makeCurrent !== false) { s.current = e.id; s.tv = "board"; s.game = null; feed(s, "Up next: " + e.name); }
      break;
    }

    case "renameEvent":
      getEvent(s, op.eid).name = clean(op.name, 40) || fail("Name needed");
      break;

    case "removeEvent": {
      const e = getEvent(s, op.eid);
      s.events = s.events.filter((x) => x !== e);
      if (s.current === e.id) s.current = null;
      if (s.game && s.game.eid === e.id) s.game = null;
      break;
    }

    case "moveEvent": {
      const i = s.events.findIndex((e) => e.id === op.eid);
      if (i < 0) fail("No such event");
      const j = i + (op.dir < 0 ? -1 : 1);
      if (j < 0 || j >= s.events.length) break;
      [s.events[i], s.events[j]] = [s.events[j], s.events[i]];
      break;
    }

    case "current": {
      if (op.eid) {
        const e = getEvent(s, op.eid);
        if (s.current !== e.id) { feed(s, "Up next: " + e.name); dropGame(s); }
        s.current = e.id;
        s.tv = "board";
      } else { s.current = null; dropGame(s); }
      break;
    }

    case "points": {
      // delta: add to the team's points in this event. set: replace them.
      const e = getEvent(s, op.eid);
      const tm = getTeam(s, op.tid);
      const before = Number(e.scores[tm.id]) || 0;
      const after = op.set !== undefined ? int(op.set, -999, 999) : int(before + int(op.delta, -999, 999), -999, 999);
      if (after === 0) delete e.scores[tm.id];
      else e.scores[tm.id] = after;
      if (e.places) delete e.places[tm.id];
      const d = after - before;
      if (d) feed(s, (d > 0 ? "+" : "") + d + " " + tm.name + " (" + e.name + ")");
      break;
    }

    case "place": {
      const e = getEvent(s, op.eid);
      const tm = getTeam(s, op.tid);
      const place = int(op.place, 0, 10);
      const before = Number(e.scores[tm.id]) || 0;
      const after = setPlace(s, e, tm, place);
      if (place && after !== before) feed(s, tm.name + ": " + ordinal(place) + " in " + e.name + (after ? " (+" + after + ")" : ""));
      break;
    }

    case "eventDone": {
      const e = getEvent(s, op.eid);
      e.done = !!op.done;
      if (e.done) {
        feed(s, e.name + " is in the books");
        if (s.current === e.id) s.current = null;
        if (s.game && s.game.eid === e.id) dropGame(s);
      }
      break;
    }

    case "clearEvent": {
      const e = getEvent(s, op.eid);
      e.scores = {};
      e.places = {};
      break;
    }

    case "placePoints": {
      const pts = (Array.isArray(op.points) ? op.points : []).slice(0, 10).map((x) => int(x, 0, 999));
      if (!pts.length) fail("Need at least one place");
      s.placePoints = pts;
      break;
    }

    case "sweater": {
      if (op.pid) {
        getPlayer(s, op.pid);
        const points = int(op.points ?? (s.sweater ? s.sweater.points : 5), 0, 999);
        s.sweater = { pid: op.pid, points };
        const tm = teamOf(s, op.pid);
        feed(s, "Ugliest Sweater: " + playerName(s, op.pid) + (tm && points ? " (+" + points + " " + tm.name + ")" : ""));
      } else s.sweater = null;
      break;
    }

    case "roll": {
      const count = int(op.count, 1, 6);
      const sides = [4, 6, 8, 10, 12, 20, 100].includes(Number(op.sides)) ? Number(op.sides) : 6;
      const faces = Array.from({ length: count }, () => 1 + Math.floor(rand() * sides));
      s.dice = { id: (s.dice ? s.dice.id : 0) + 1, kind: "dice", sides, faces, label: clean(op.label, 40), at: Date.now() };
      break;
    }

    case "pick": {
      // Fate picks a random team or guest (e.g. who gets the saran wrap ball first).
      let pool;
      if (op.what === "team") pool = s.teams.map((x) => x.name);
      else if (op.what === "teamPlayer") pool = getTeam(s, op.tid).players.map((pid) => playerName(s, pid));
      else pool = s.players.map((p) => p.name);
      if (!pool.length) fail("Nobody to pick from yet");
      const result = pool[Math.floor(rand() * pool.length)];
      s.dice = { id: (s.dice ? s.dice.id : 0) + 1, kind: "pick", pool, result, label: clean(op.label, 40), at: Date.now() };
      break;
    }

    case "timer": {
      // start (countdown if seconds > 0, else stopwatch), pause, resume, clear.
      const now = Date.now();
      const t = s.timer;
      if (op.action === "start") {
        const seconds = int(op.seconds ?? 0, 0, 3600);
        s.timer = { id: (t ? t.id : 0) + 1, seconds, startAt: now, pausedAt: null, label: clean(op.label, 40) };
      } else if (op.action === "pause" && t && !t.pausedAt) t.pausedAt = now;
      else if (op.action === "resume" && t && t.pausedAt) { t.startAt += now - t.pausedAt; t.pausedAt = null; }
      else if (op.action === "clear") s.timer = null;
      break;
    }

    case "triviaAdd": {
      const q = clean(op.q, 200) || fail("Type a question");
      if (s.trivia.questions.length >= 200) fail("That's plenty of questions");
      s.trivia.questions.push({ id: newId(s, "q"), q, a: clean(op.a, 120) });
      break;
    }

    case "triviaPack": {
      const have = new Set(s.trivia.questions.map((x) => x.q));
      for (const [q, a] of TRIVIA_PACK) if (!have.has(q)) s.trivia.questions.push({ id: newId(s, "q"), q, a });
      break;
    }

    case "triviaRemove":
      s.trivia.questions = s.trivia.questions.filter((x) => x.id !== op.qid);
      if (s.trivia.showing && s.trivia.showing.qid === op.qid) s.trivia.showing = null;
      break;

    case "triviaShow": {
      const q = s.trivia.questions.find((x) => x.id === op.qid) || fail("No such question");
      q.used = true;
      const n = s.trivia.questions.indexOf(q) + 1;
      s.trivia.showing = { qid: q.id, n, revealed: false, answered: [], answers: null, awarded: false };
      break;
    }

    // A player sent (or changed) their answer from their phone. The text stays private until the reveal.
    case "triviaAnswered": {
      const sh = s.trivia.showing;
      if (!sh || sh.qid !== op.qid || sh.revealed) fail("Answers are closed for this question");
      sh.answered = sh.answered || [];
      if (!sh.answered.includes(op.pid)) sh.answered.push(op.pid);
      break;
    }

    case "triviaReveal": {
      const sh = s.trivia.showing;
      if (!sh) break;
      sh.revealed = true;
      // op._answers {pid: text} is filled in by the Party object from storage, never by the client.
      const q = s.trivia.questions.find((x) => x.id === sh.qid);
      const ids = new Set(s.players.map((p) => p.id));
      sh.answers = Object.entries(op._answers || {})
        .filter(([pid]) => ids.has(pid))
        .map(([pid, a]) => ({ pid, a: clean(a, 80), ok: answerMatches(a, q ? q.a : "") }));
      break;
    }

    case "triviaMark": {
      const sh = s.trivia.showing;
      const row = sh && sh.answers && sh.answers.find((x) => x.pid === op.pid);
      if (!row) fail("No such answer");
      row.ok = !!op.ok;
      break;
    }

    // +1 to every team where at least one player got it right.
    case "triviaAward": {
      const sh = s.trivia.showing;
      if (!sh || !sh.answers) fail("Reveal the answer first");
      if (sh.awarded) fail("Points already given for this question");
      const e = getEvent(s, op.eid);
      const got = new Set();
      for (const r of sh.answers) {
        if (!r.ok) continue;
        const t = s.teams.find((tm) => tm.players.includes(r.pid));
        if (t) got.add(t.id);
      }
      for (const tid of got) e.scores[tid] = (Number(e.scores[tid]) || 0) + 1;
      sh.awarded = true;
      feed(s, got.size ? "+1 " + s.teams.filter((t) => got.has(t.id)).map((t) => t.name).join(", ") + " (" + e.name + ")" : "Nobody got that one");
      break;
    }

    case "triviaHide":
      s.trivia.showing = null;
      break;

    case "voteOpen":
      s.vote = { open: true, count: 0, results: null, shown: false, round: ((s.vote && s.vote.round) || 0) + 1 };
      feed(s, "Ugly sweater voting is open!");
      break;

    case "voteClose": {
      // op._votes is filled in by the Party object from storage, never by the client.
      if (!s.vote) fail("Voting hasn't started");
      const tally = {};
      const firsts = {};
      for (const v of Object.values(op._votes || {})) {
        (v.picks || []).forEach((pid, i) => {
          if (!s.players.some((p) => p.id === pid)) return;
          tally[pid] = (tally[pid] || 0) + (3 - i);
          if (i === 0) firsts[pid] = (firsts[pid] || 0) + 1;
        });
      }
      s.vote.open = false;
      s.vote.results = Object.keys(tally)
        .map((pid) => ({ pid, points: tally[pid], firsts: firsts[pid] || 0 }))
        .sort((a, b) => b.points - a.points || b.firsts - a.firsts)
        .slice(0, 10);
      break;
    }

    case "voteShow":
      if (!s.vote || !s.vote.results) fail("Close the voting first");
      s.vote.shown = !!op.shown;
      if (s.vote.shown) feed(s, "The ugly sweater results are in…");
      break;

    case "voteReset":
      s.vote = null;
      break;

    case "clearDice":
      s.dice = null;
      break;

    case "announce": {
      const text = clean(op.text, 120);
      s.announce = text ? { id: (s.announce ? s.announce.id : 0) + 1, text, at: Date.now() } : null;
      break;
    }

    case "tv":
      if (!["board", "draft", "final"].includes(op.mode)) fail("Unknown screen");
      if (op.mode === "final") {
        // Medals need a clear order: any tie still standing is settled by a dice roll-off.
        const rows = standings(s);
        if (rows.some((r, i) => i && r.rank === rows[i - 1].rank)) {
          const rolls = rows.map((r) => ({ id: r.team.id, total: r.total, roll: rand() }));
          rolls.sort((a, b) => b.total - a.total || b.roll - a.roll);
          s.tiebreak = rolls.map((r) => r.id);
          s.order = null;
          feed(s, "Ties settled by the dice");
        }
        if (!s.order) s.order = pickOrder(s, rand);
      }
      s.tv = op.mode;
      if (op.mode === "final") feed(s, "And the winners are…");
      break;

    case "rolloff": {
      // Settle tied teams with a dice roll-off: stored order breaks ties in standings.
      const rows = standings({ ...s, tiebreak: null });
      const rolls = rows.map((r) => ({ id: r.team.id, total: r.total, roll: rand() }));
      rolls.sort((a, b) => b.total - a.total || b.roll - a.roll);
      s.tiebreak = rolls.map((r) => r.id);
      s.order = null;
      feed(s, "Ties settled by the dice");
      break;
    }

    case "makeOrder":
      s.order = pickOrder(s, rand);
      break;

    case "eventKind":
      getEvent(s, op.eid).kind = op.kind === "relay" ? "relay" : "score";
      if (s.game && s.game.eid === op.eid && !s.game.startAt) s.game = null;
      break;

    /* ----- the game screen ----- */
    case "gameStart": {
      // Starts the clock on the current event. Relay events also pick each team's first player.
      const e = s.events.find((x) => x.id === s.current) || fail("Start an event first");
      if (!s.teams.length) fail("Draft teams first");
      const relay = e.kind === "relay";
      const turns = Math.max(...s.teams.map((t) => t.players.length));
      const now = Date.now();
      const teams = {};
      for (const tm of s.teams) {
        const run = { up: null, done: [], turns: relay ? turns : 0, finishedAt: null, place: null };
        if (relay) run.up = nextUp(tm, run, rand);
        teams[tm.id] = run;
      }
      s.game = { id: (prev.game ? prev.game.id || 0 : 0) + 1, eid: e.id, relay, startAt: now, endAt: null, teams };
      // The game runs on the party timer: a stopwatch from now. The Timer tab can pause it or swap in a countdown.
      s.timer = { id: (s.timer ? s.timer.id : 0) + 1, seconds: 0, startAt: now, pausedAt: null, label: e.name };
      e.scores = {};
      e.places = {};
      s.tv = "board";
      feed(s, "Go! " + e.name + " has started");
      break;
    }

    case "turnDone": {
      // A team says its player is done; the next one is picked at random right now (so nobody can prep).
      const g = s.game;
      if (!g || !g.startAt || g.endAt) fail("The game isn't running");
      if (!g.relay) fail("This event doesn't take turns");
      const tm = getTeam(s, op.tid);
      const run = g.teams[tm.id] || fail("That team isn't in this game");
      if (run.finishedAt) fail(tm.name + " already finished");
      if (op.expect && run.up !== op.expect) fail("Already moved on to " + playerName(s, run.up));
      if (run.up) run.done.push(run.up);
      const now = Date.now();
      if (run.done.length >= run.turns || !tm.players.length) finishTeam(s, tm, now);
      else run.up = nextUp(tm, run, rand);
      break;
    }

    case "teamFinish": {
      // First team done, second team done… (plain events, or the host overriding a relay).
      const g = s.game;
      if (!g || !g.startAt || g.endAt) fail("The game isn't running");
      const tm = getTeam(s, op.tid);
      if (!g.teams[tm.id]) g.teams[tm.id] = { up: null, done: [], turns: 0, finishedAt: null, place: null };
      finishTeam(s, tm, Date.now());
      break;
    }

    case "gameEnd":
      if (s.game && s.game.startAt && !s.game.endAt) {
        s.game.endAt = Date.now();
        pauseClock(s, s.game.endAt);
        if (s.game.relay) rankUnfinished(s, s.game.endAt);
      }
      break;

    case "gameReset":
      dropGame(s);
      break;

    /* ----- the door ----- */
    case "knock": {
      // Sent by the Party object for a guest's phone (never trusted for anything else).
      const name = clean(op.name, 30) || fail("Type your name");
      if (s.door.length >= MAX_DOOR) fail("The door's crowded. Try again in a minute.");
      s.door.push({ kid: String(op.kid), name, at: Date.now() });
      if (s.doorMode === "open") admit(s, String(op.kid));
      break;
    }

    case "admit":
      admit(s, op.kid);
      break;

    case "admitAll":
      for (const d of s.door.slice()) admit(s, d.kid);
      break;

    case "deny":
      s.door = s.door.filter((x) => x.kid !== op.kid);
      break;

    case "doorMode":
      s.doorMode = op.mode === "open" ? "open" : "ask";
      if (s.doorMode === "open") for (const d of s.door.slice()) admit(s, d.kid);
      break;

    default:
      fail("Unknown change");
  }
  return s;
}

// White elephant pick order: the winning team's guests first (shuffled within the team), and so on.
export function pickOrder(s, rand) {
  const out = [];
  for (const r of standings(s)) {
    for (const pid of shuffle(r.team.players, rand)) out.push({ pid, tid: r.team.id });
  }
  const placed = new Set(out.map((o) => o.pid));
  for (const p of shuffle(s.players.filter((p) => !placed.has(p.id)), rand)) out.push({ pid: p.id, tid: null });
  return out;
}
