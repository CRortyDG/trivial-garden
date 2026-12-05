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
