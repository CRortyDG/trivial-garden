// Shared by the Worker and the pages: scoring and standings.

export const TEAM_COLORS = ["red", "green", "gold", "blue", "plum", "silver"];

export const TEAM_NAMES = [
  "The Isthmus Elves",
  "Mendota Mittens",
  "Monona Snowmen",
  "Wingra Wreaths",
  "The Capitol Carolers",
  "State Street Sleighers",
  "The Nog Hogs",
  "Figgy Puddings",
  "The Tinsel Titans",
  "Saran Rap Gods",
];

export function teamOf(state, pid) {
  return state.teams.find((t) => t.players.includes(pid)) || null;
}

export function playerName(state, pid) {
  const p = state.players.find((x) => x.id === pid);
  return p ? p.name : "?";
}

// Points a team has, event by event, plus the sweater bonus.
export function totals(state) {
  const out = {};
  for (const t of state.teams) out[t.id] = 0;
  for (const e of state.events) {
    for (const [tid, pts] of Object.entries(e.scores || {})) {
      if (tid in out) out[tid] += Number(pts) || 0;
    }
  }
  if (state.sweater && state.sweater.pid) {
    const t = teamOf(state, state.sweater.pid);
    if (t) out[t.id] += Number(state.sweater.points) || 0;
  }
  return out;
}

// Teams best-first with a shared rank for ties (1, 2, 2, 4).
// A stored tiebreak order (from a roll-off) settles ties when present.
export function standings(state) {
  const tot = totals(state);
  const tb = state.tiebreak || [];
  const tbi = (id) => { const i = tb.indexOf(id); return i < 0 ? 999 : i; };
  const rows = state.teams.map((t, i) => ({ team: t, total: tot[t.id] || 0, i }));
  rows.sort((a, b) => b.total - a.total || tbi(a.team.id) - tbi(b.team.id) || a.i - b.i);
  let rank = 0;
  rows.forEach((r, i) => {
    const prev = rows[i - 1];
    const sameAsPrev = prev && prev.total === r.total && !(tbi(prev.team.id) < 999 && tbi(r.team.id) < 999);
    rank = sameAsPrev ? rank : i + 1;
    r.rank = rank;
  });
  return rows;
}

export const ordinal = (n) => {
  const s = ["th", "st", "nd", "rd"], v = n % 100;
  return n + (s[(v - 20) % 10] || s[v] || s[0]);
};
