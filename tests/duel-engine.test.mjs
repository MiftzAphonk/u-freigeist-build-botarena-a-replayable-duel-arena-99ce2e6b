import assert from "node:assert/strict";
import { generateOrdersFromSeed, validateBid, resolveSealedBidOrder, runDuelByBotIds,
  runRoundRobinLeaderboard, compareBotVersions } from "../game/sealed-bid-duel-engine.js";
import { BUILTIN_BOTS, getBotById } from "../game/bot-interface-and-builtin-bots.js";
import { exportDuelLogToJson, importDuelLogFromJson } from "../game/duel-log-export-import.js";

let passed = 0;
const check = (name, fn) => { fn(); passed++; console.log("ok -", name); };

check("30 orders, size 1-5, ceiling 8-28, cost=3*size", () => {
  for (const seed of ["1", "arena-7", "xyz", "2026"]) {
    const orders = generateOrdersFromSeed(seed);
    assert.equal(orders.length, 30);
    for (const o of orders) {
      assert.ok(o.size >= 1 && o.size <= 5);
      assert.ok(o.ceiling >= 8 && o.ceiling <= 28);
      assert.equal(o.cost, 3 * o.size);
    }
  }
});

check("invalid bids rejected: <=cost, >ceiling, insufficient capacity, non-integer, pass", () => {
  const order = { index: 0, size: 2, ceiling: 20, cost: 6 };
  assert.equal(validateBid(6, order, 24).valid, false);
  assert.equal(validateBid(3, order, 24).valid, false);
  assert.equal(validateBid(21, order, 24).valid, false);
  assert.equal(validateBid(10, order, 1).valid, false);
  assert.equal(validateBid(10.5, order, 24).valid, false);
  assert.equal(validateBid(null, order, 24).valid, false);
  assert.equal(validateBid(7, order, 24).valid, true);
  assert.equal(validateBid(20, order, 2).valid, true);
});

const seat = (id, cap = 24) => ({ bot: getBotById(id), capacity: cap, score: 0 });

check("lowest valid bid wins, profit = bid - 3*size", () => {
  const r = resolveSealedBidOrder({ index: 0, size: 3, ceiling: 25, cost: 9 }, [18, 12], [seat("sprint"), seat("marge")]);
  assert.equal(r.winnerSeat, "B");
  assert.equal(r.profit, 12 - 9);
});

check("tie -> fixed Seat A priority", () => {
  const r = resolveSealedBidOrder({ index: 0, size: 1, ceiling: 20, cost: 3 }, [10, 10], [seat("sprint"), seat("marge")]);
  assert.equal(r.winnerSeat, "A");
  assert.match(r.why, /Seat A has fixed priority/);
});

check("no valid bid -> nobody", () => {
  const r = resolveSealedBidOrder({ index: 0, size: 5, ceiling: 8, cost: 15 }, [16, null], [seat("sprint"), seat("marge")]);
  assert.equal(r.winnerSeat, null);
  assert.equal(r.profit, 0);
});

check("seat-swap double playing, fresh 24 capacity, totals add up", () => {
  const d = runDuelByBotIds("arena-7", "sprint", "taktik-v2");
  assert.equal(d.playings.length, 2);
  assert.deepEqual(d.playings[0].seats, ["sprint", "taktik-v2"]);
  assert.deepEqual(d.playings[1].seats, ["taktik-v2", "sprint"]);
  for (const p of d.playings) assert.equal(p.rounds.length, 30);
  assert.equal(d.totals.A, d.playings[0].scores[0] + d.playings[1].scores[1]);
  assert.equal(d.totals.B, d.playings[0].scores[1] + d.playings[1].scores[0]);
  assert.equal(d.winner, d.totals.A === d.totals.B ? "draw" : d.totals.A > d.totals.B ? "A" : "B");
});

check("capacity never negative, winner spends size, score = sum of profits", () => {
  for (const a of BUILTIN_BOTS) for (const b of BUILTIN_BOTS) {
    const d = runDuelByBotIds("cap-check", a.id, b.id);
    for (const p of d.playings) {
      let caps = [24, 24], scores = [0, 0];
      for (const r of p.rounds) {
        if (r.winnerSeat) {
          const i = r.winnerSeat === "A" ? 0 : 1;
          caps[i] -= r.size; scores[i] += r.profit;
          assert.equal(r.profit, r.bids[i].bid - 3 * r.size);
        }
        assert.deepEqual(r.capacitiesAfter, caps);
        assert.deepEqual(r.scoresAfter, scores);
        assert.ok(caps[0] >= 0 && caps[1] >= 0);
      }
      assert.deepEqual(p.scores, scores);
    }
  }
});

check("determinism: same seed+bots -> identical log+hash; different seed -> different orders", () => {
  const d1 = runDuelByBotIds("seed-42", "zufall-fix", "marge");
  const d2 = runDuelByBotIds("seed-42", "zufall-fix", "marge");
  assert.equal(JSON.stringify(d1), JSON.stringify(d2));
  assert.equal(d1.hash, d2.hash);
  assert.notDeepEqual(generateOrdersFromSeed("seed-42"), generateOrdersFromSeed("seed-43"));
});

check("at least 4 distinct deterministic built-in bots incl. Taktik v1+v2", () => {
  assert.ok(BUILTIN_BOTS.length >= 4);
  assert.ok(getBotById("taktik-v1") && getBotById("taktik-v2"));
  const s = { seed: "t", playing: 1, seat: "A", orderIndex: 0, ordersLeft: 30,
    order: { size: 2, ceiling: 24, cost: 6 }, ownCapacity: 24, ownScore: 0, history: [], random01: 0.5 };
  const bids = BUILTIN_BOTS.map((b) => b.decideBid(s));
  assert.ok(new Set(bids).size >= 4, "strategies differ: " + bids);
});

check("leaderboard points math (3/win, 1/draw), both seat orders", () => {
  const ids = BUILTIN_BOTS.map((b) => b.id);
  const lb = runRoundRobinLeaderboard(ids, "2026");
  assert.equal(lb.matches.length, ids.length * (ids.length - 1)); // each pair, both orientations
  for (const row of lb.rows) {
    assert.equal(row.played, 2 * (ids.length - 1));
    assert.equal(row.wins + row.draws + row.losses, row.played);
    assert.equal(row.points, 3 * row.wins + row.draws);
    assert.ok(Math.abs(row.averageScore - row.scoreTotal / row.played) < 1e-9);
  }
  const totalPoints = lb.rows.reduce((s, r) => s + r.points, 0);
  const decisive = lb.matches.filter((m) => m.winner !== "draw").length;
  assert.equal(totalPoints, 3 * decisive + 2 * (lb.matches.length - decisive));
});

check("version comparison: same opponents+seeds, diff and changed orders consistent", () => {
  const cmp = compareBotVersions({ versionX: "taktik-v1", versionY: "taktik-v2",
    opponentIds: ["sprint", "marge", "zufall-fix"], seeds: ["s1", "s2", "s3"] });
  assert.equal(cmp.perOpponent.length, 3);
  assert.equal(cmp.summary.diff, cmp.summary.yScore - cmp.summary.xScore);
  assert.equal(cmp.summary.duelsEach, 9);
  for (const c of cmp.changedOrders) assert.ok(c.order >= 1 && c.order <= 30 && c.playing >= 1 && c.playing <= 2);
});

check("export/import round-trip verifies hash and replay", () => {
  const d = runDuelByBotIds("export-1", "sniper", "taktik-v2");
  const back = importDuelLogFromJson(exportDuelLogToJson(d));
  assert.equal(back.duel.hash, d.hash);
  assert.equal(back.hashMatches, true);
  assert.equal(back.replayVerified, true);
  assert.throws(() => importDuelLogFromJson("{}"), /format/);
  assert.throws(() => importDuelLogFromJson("nope"), /JSON/);
});

console.log(`\n${passed} tests passed`);
