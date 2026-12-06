import { test } from "node:test";
import assert from "node:assert/strict";
import { apply, blankState } from "../worker/ops.js";
import { standings, totals } from "../public/shared.js";

let seed = 1;
const rand = () => ((seed = (seed * 16807) % 2147483647) / 2147483647);
const names = "Ann,Bo,Cy,Di,Ed,Fay,Gus,Hal,Ivy,Jo,Kit,Lu";

function party() {
  let s = blankState("");
  s = apply(s, { type: "addPlayers", names }, rand);
  s = apply(s, { type: "draft", teams: 4 }, rand);
  return s;
}

test("draft deals 12 guests into 4 teams of 3, everyone once", () => {
  const s = party();
  assert.equal(s.teams.length, 4);
  assert.deepEqual(s.teams.map((t) => t.players.length), [3, 3, 3, 3]);
  const all = s.teams.flatMap((t) => t.players);
  assert.equal(new Set(all).size, 12);
  assert.equal(new Set(s.teams.map((t) => t.name)).size, 4);
});

test("places, points, sweater add up; ties share a rank", () => {
  let s = party();
  const [a, b, c, d] = s.teams.map((t) => t.id);
  const e = s.events[0].id;
  s = apply(s, { type: "place", eid: e, tid: a, place: 1 }, rand);
  s = apply(s, { type: "place", eid: e, tid: b, place: 2 }, rand);
  s = apply(s, { type: "points", eid: e, tid: c, delta: 3 }, rand);
  assert.equal(totals(s)[a], 5);
  const rows = standings(s);
  assert.equal(rows[0].team.id, a);
  assert.equal(rows[1].rank, 2);
  assert.equal(rows[2].rank, 2); // b and c tied on 3
  assert.equal(rows[3].rank, 4);
  const pid = s.teams[3].players[0];
  s = apply(s, { type: "sweater", pid, points: 10 }, rand);
  assert.equal(standings(s)[0].team.id, d);
});

test("roll-off settles ties and pick order puts the winners first", () => {
  let s = party();
  const e = s.events[0].id;
  s = apply(s, { type: "points", eid: e, tid: s.teams[0].id, delta: 2 }, rand);
  s = apply(s, { type: "rolloff" }, rand);
  const rows = standings(s);
  assert.deepEqual(rows.map((r) => r.rank), [1, 2, 3, 4]);
  s = apply(s, { type: "tv", mode: "final" }, rand);
  assert.equal(s.order.length, 12);
  assert.ok(s.teams[0].players.includes(s.order[0].pid));
});

test("custom events, latecomers, removal, bad input", () => {
  let s = party();
  s = apply(s, { type: "addEvent", name: "Cookie <b>face</b> 2" }, rand);
  assert.equal(s.current, s.events.at(-1).id);
  s = apply(s, { type: "addPlayers", names: "Zed" }, rand);
  assert.ok(s.teams.some((t) => t.players.length === 4));
  const zed = s.players.at(-1).id;
  s = apply(s, { type: "removePlayer", pid: zed }, rand);
  assert.ok(!s.teams.some((t) => t.players.includes(zed)));
  assert.throws(() => apply(s, { type: "points", eid: "nope", tid: s.teams[0].id, delta: 1 }));
  assert.throws(() => apply(s, { type: "hack" }));
  assert.throws(() => apply(s, { type: "points", eid: s.events[0].id, tid: s.teams[0].id, delta: "x" }));
});

test("dice", () => {
  let s = party();
  s = apply(s, { type: "roll", count: 2, sides: 6 }, rand);
  assert.equal(s.dice.faces.length, 2);
  assert.ok(s.dice.faces.every((f) => f >= 1 && f <= 6));
  s = apply(s, { type: "pick", what: "team" }, rand);
  assert.ok(s.teams.some((t) => t.name === s.dice.result));
});

test("showing medals settles any tie first", () => {
  let s = party();
  s = apply(s, { type: "tv", mode: "final" }, rand);
  const rows = standings(s);
  assert.deepEqual(rows.map((r) => r.rank), [1, 2, 3, 4]);
});

test("timer and trivia", () => {
  let s = party();
  s = apply(s, { type: "timer", action: "start", seconds: 60 }, rand);
  assert.equal(s.timer.seconds, 60);
  s = apply(s, { type: "timer", action: "pause" }, rand);
  assert.ok(s.timer.pausedAt);
  s = apply(s, { type: "timer", action: "resume" }, rand);
  assert.equal(s.timer.pausedAt, null);
  s = apply(s, { type: "triviaPack" }, rand);
  const n = s.trivia.questions.length;
  s = apply(s, { type: "triviaPack" }, rand);
  assert.equal(s.trivia.questions.length, n);
  s = apply(s, { type: "triviaShow", qid: s.trivia.questions[2].id }, rand);
  assert.equal(s.trivia.showing.n, 3);
  s = apply(s, { type: "triviaReveal" }, rand);
  assert.ok(s.trivia.showing.revealed);
  assert.throws(() => apply(s, { type: "triviaAdd", q: "  " }, rand));
});

test("door: knock, let in claims a typed name, others go to the smallest team", () => {
  let s = party();
  s = apply(s, { type: "knock", kid: "k1", name: "ann" }, rand);
  assert.equal(s.door.length, 1);
  s = apply(s, { type: "admit", kid: "k1" }, rand);
  assert.equal(s.door.length, 0);
  assert.equal(s.players.find((p) => p.id === s.seated.k1).name, "Ann");
  assert.equal(s.players.length, 12);
  s = apply(s, { type: "knock", kid: "k2", name: "Newbie" }, rand);
  s = apply(s, { type: "admit", kid: "k2" }, rand);
  assert.equal(s.players.length, 13);
  assert.ok(s.teams.some((t) => t.players.includes(s.seated.k2)));
  // A second "Ann" doesn't steal the first one's seat.
  s = apply(s, { type: "knock", kid: "k3", name: "Ann" }, rand);
  s = apply(s, { type: "admit", kid: "k3" }, rand);
  assert.notEqual(s.seated.k3, s.seated.k1);
  assert.equal(s.players.find((p) => p.id === s.seated.k3).name, "Ann 2");
  s = apply(s, { type: "doorMode", mode: "open" }, rand);
  s = apply(s, { type: "knock", kid: "k4", name: "Walk In" }, rand);
  assert.ok(s.seated.k4);
});

test("relay: everyone goes once in a random order, first team done gets 1st", () => {
  let s = party();
  s = apply(s, { type: "current", eid: "e2" }, rand); // Cookie face, a relay
  s = apply(s, { type: "gameStart" }, rand);
  const [a, b] = s.teams;
  const seen = [];
  for (let i = 0; i < 3; i++) {
    const up = s.game.teams[a.id].up;
    assert.ok(a.players.includes(up));
    assert.ok(!seen.includes(up));
    seen.push(up);
    s = apply(s, { type: "turnDone", tid: a.id, expect: up }, rand);
  }
  assert.equal(s.game.teams[a.id].place, 1);
  assert.equal(s.events[1].scores[a.id], 5);
  // A stale double tap is refused.
  const up = s.game.teams[b.id].up;
  s = apply(s, { type: "turnDone", tid: b.id, expect: up }, rand);
  assert.throws(() => apply(s, { type: "turnDone", tid: b.id, expect: up }, rand));
});

test("relay: a smaller team takes the same number of turns, never the same person twice in a row", () => {
  let s = party();
  s = apply(s, { type: "addPlayers", names: "Max" }, rand); // one team now has 4
  s = apply(s, { type: "current", eid: "e1" }, rand);
  s = apply(s, { type: "gameStart" }, rand);
  const small = s.teams.find((t) => t.players.length === 3);
  let last = null;
  for (let i = 0; i < 4; i++) {
    const up = s.game.teams[small.id].up;
    assert.notEqual(up, last);
    last = up;
    s = apply(s, { type: "turnDone", tid: small.id, expect: up }, rand);
  }
  assert.equal(s.game.teams[small.id].place, 1);
});

test("plain event: teams finish in order, game ends when all are done", () => {
  let s = party();
  s = apply(s, { type: "current", eid: "e3" }, rand);
  s = apply(s, { type: "gameStart" }, rand);
  assert.equal(s.game.relay, false);
  for (const t of s.teams) s = apply(s, { type: "teamFinish", tid: t.id }, rand);
  assert.deepEqual(s.teams.map((t) => s.game.teams[t.id].place), [1, 2, 3, 4]);
  assert.ok(s.game.endAt);
  assert.deepEqual(s.teams.map((t) => s.events[2].scores[t.id]), [5, 3, 2, 1]);
});

test("game runs on the party timer: start makes a stopwatch, ending pauses it", () => {
  let s = party();
  s = apply(s, { type: "current", eid: "e3" }, rand);
  s = apply(s, { type: "gameStart" }, rand);
  assert.equal(s.timer.seconds, 0);
  assert.equal(s.timer.pausedAt, null);
  s = apply(s, { type: "gameEnd" }, rand);
  assert.ok(s.timer.pausedAt);
  s = apply(s, { type: "gameReset" }, rand);
  assert.equal(s.timer, null);
});

test("time's up on a relay ranks teams still going by turns done; Done clears the clock", () => {
  let s = party();
  s = apply(s, { type: "current", eid: "e2" }, rand);
  s = apply(s, { type: "gameStart" }, rand);
  const [a, b, c, d] = s.teams;
  for (let i = 0; i < 3; i++) s = apply(s, { type: "turnDone", tid: a.id }, rand); // a finishes
  s = apply(s, { type: "turnDone", tid: b.id }, rand);
  s = apply(s, { type: "turnDone", tid: b.id }, rand); // b: 2 turns
  s = apply(s, { type: "turnDone", tid: c.id }, rand); // c: 1, d: 0
  s = apply(s, { type: "gameEnd" }, rand);
  assert.deepEqual([a, b, c, d].map((t) => s.game.teams[t.id].place), [1, 2, 3, 4]);
  assert.equal(s.events[1].scores[d.id], 1);
  s = apply(s, { type: "eventDone", eid: "e2", done: true }, rand);
  assert.equal(s.timer, null);
  assert.equal(s.game, null);
});

import { answerMatches } from "../worker/ops.js";
test("trivia answer matching", () => {
  assert.ok(answerMatches("paris", "Paris"));
  assert.ok(answerMatches("Paris, France", "Paris"));
  assert.ok(answerMatches("4", "Four"));
  assert.ok(answerMatches("monona and mendota", "Mendota and Monona"));
  assert.ok(!answerMatches("London", "Paris"));
});
