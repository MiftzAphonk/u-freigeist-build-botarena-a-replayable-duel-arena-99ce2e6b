// BotArena sealed-bid duel engine — pure, deterministic, shared by UI and tests.
// Rules: 30 delivery orders (size 1-5, ceiling 8-28). Each bot starts each playing
// with 24 capacity. Cost = 3 points per unit. Hidden integer bid or pass; valid iff
// cost < bid <= ceiling and capacity suffices. Lowest valid bid wins; ties go to
// Seat A (fixed seat priority). No valid bid -> nobody. Winner spends capacity and
// earns bid - cost. The same 30 orders are played twice with seats swapped.
import { getBotById } from "./bot-interface-and-builtin-bots.js";

export const ORDERS_PER_DUEL = 30;
export const START_CAPACITY = 24;
export const COST_PER_UNIT = 3;
export const TIE_PRIORITY_SEAT = "A"; // fixed: Seat A (left) wins equal bids

// --- deterministic seeded RNG (string seed -> mulberry32 stream) ---
export function hashSeedString(text) {
  let h = 2166136261 >>> 0;
  for (let i = 0; i < text.length; i++) { h ^= text.charCodeAt(i); h = Math.imul(h, 16777619); }
  return h >>> 0;
}
export function seededRandomStream(seed) {
  let a = hashSeedString(String(seed));
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
const random01For = (seed, playing, orderIndex, botId) =>
  seededRandomStream(`${seed}|p${playing}|o${orderIndex}|${botId}`)();

export function generateOrdersFromSeed(seed) {
  const rnd = seededRandomStream("orders:" + String(seed));
  return Array.from({ length: ORDERS_PER_DUEL }, (_, index) => {
    const size = 1 + Math.floor(rnd() * 5);          // 1..5 capacity units
    const ceiling = 8 + Math.floor(rnd() * 21);      // 8..28 points
    return { index, size, ceiling, cost: COST_PER_UNIT * size };
  });
}

export function validateBid(bid, order, capacityLeft) {
  if (bid === null || bid === undefined) return { valid: false, reason: "passed" };
  if (!Number.isInteger(bid)) return { valid: false, reason: "not an integer bid" };
  if (capacityLeft < order.size) return { valid: false, reason: `not enough capacity (${capacityLeft} < ${order.size})` };
  if (bid <= order.cost) return { valid: false, reason: `bid ${bid} ≤ cost ${order.cost}` };
  if (bid > order.ceiling) return { valid: false, reason: `bid ${bid} > ceiling ${order.ceiling}` };
  return { valid: true, reason: "valid" };
}

// Resolve one sealed-bid order. seats: [{bot, capacity, score}, {bot, capacity, score}]
export function resolveSealedBidOrder(order, bids, seats) {
  const judged = bids.map((bid, i) => ({
    seat: i === 0 ? "A" : "B", bot: seats[i].bot.id, bid: bid ?? null,
    ...validateBid(bid, order, seats[i].capacity),
  }));
  const valid = judged.filter((j) => j.valid);
  let winnerSeat = null, profit = 0, why;
  if (valid.length === 0) {
    why = `No valid bid — order goes to nobody (${judged.map((j) => `${j.seat}: ${j.reason}`).join("; ")}).`;
  } else {
    const low = Math.min(...valid.map((j) => j.bid));
    const tied = valid.filter((j) => j.bid === low);
    const win = tied.length > 1 ? tied.find((j) => j.seat === TIE_PRIORITY_SEAT) : tied[0];
    winnerSeat = win.seat;
    profit = win.bid - order.cost;
    why = tied.length > 1
      ? `Tie at ${low} — Seat ${TIE_PRIORITY_SEAT} has fixed priority and wins. Profit ${win.bid} − ${order.cost} = ${profit}.`
      : valid.length === 1
        ? `Only valid bid (${win.bid}) wins. Profit ${win.bid} − ${order.cost} = ${profit}.`
        : `Lowest valid bid ${win.bid} beats ${valid.find((j) => j !== win).bid}. Profit ${win.bid} − ${order.cost} = ${profit}.`;
  }
  return { judged, winnerSeat, profit, why };
}

function playOnePlaying(seed, orders, seatBots, playing) {
  const seats = seatBots.map((bot) => ({ bot, capacity: START_CAPACITY, score: 0 }));
  const rounds = [];
  for (const order of orders) {
    const bids = seats.map((s, i) => s.bot.decideBid({
      seed: String(seed), playing, seat: i === 0 ? "A" : "B",
      orderIndex: order.index, ordersLeft: ORDERS_PER_DUEL - order.index,
      order: { size: order.size, ceiling: order.ceiling, cost: order.cost },
      ownBotId: s.bot.id, ownCapacity: s.capacity, ownScore: s.score,
      history: rounds.slice(),
      random01: random01For(seed, playing, order.index, s.bot.id),
    }));
    const { judged, winnerSeat, profit, why } = resolveSealedBidOrder(order, bids, seats);
    if (winnerSeat) {
      const w = seats[winnerSeat === "A" ? 0 : 1];
      w.capacity -= order.size;
      w.score += profit;
    }
    rounds.push({
      playing, index: order.index, size: order.size, ceiling: order.ceiling, cost: order.cost,
      bids: judged, winnerSeat,
      winnerBot: winnerSeat ? seats[winnerSeat === "A" ? 0 : 1].bot.id : null,
      profit, why,
      capacitiesAfter: seats.map((s) => s.capacity),
      scoresAfter: seats.map((s) => s.score),
    });
  }
  return {
    playing, seats: seatBots.map((b) => b.id), rounds,
    scores: seats.map((s) => s.score), capacitiesLeft: seats.map((s) => s.capacity),
  };
}

// Short stable hash of the canonical duel log (FNV-1a, 8 hex chars).
export function hashDuelLog(duelWithoutHash) {
  const text = JSON.stringify(duelWithoutHash);
  let h = 2166136261 >>> 0;
  for (let i = 0; i < text.length; i++) { h ^= text.charCodeAt(i); h = Math.imul(h, 16777619); }
  return (h >>> 0).toString(16).padStart(8, "0");
}

// Full duel: same orders twice, seats swapped, fresh 24 capacity each playing.
// botA/botB are bot objects (see bot-interface-and-builtin-bots.js).
export function runSealedBidDuel({ seed, botA, botB }) {
  const orders = generateOrdersFromSeed(seed);
  const playings = [
    playOnePlaying(seed, orders, [botA, botB], 1),
    playOnePlaying(seed, orders, [botB, botA], 2), // seats swapped
  ];
  const totals = {
    A: playings[0].scores[0] + playings[1].scores[1],
    B: playings[0].scores[1] + playings[1].scores[0],
  };
  const duel = {
    format: "botarena-duel-log/v1",
    seed: String(seed),
    bots: { A: botA.id, B: botB.id },
    rules: { orders: ORDERS_PER_DUEL, startCapacity: START_CAPACITY, costPerUnit: COST_PER_UNIT, tiePrioritySeat: TIE_PRIORITY_SEAT },
    orders, playings, totals,
    winner: totals.A === totals.B ? "draw" : totals.A > totals.B ? "A" : "B",
  };
  duel.hash = hashDuelLog(duel);
  return duel;
}
export const runDuelByBotIds = (seed, botIdA, botIdB) =>
  runSealedBidDuel({ seed, botA: getBotById(botIdA), botB: getBotById(botIdB) });

// Round-robin league: every pair meets in both seat orders (A-vs-B and B-vs-A duels,
// each duel itself seat-swapped). League points: 3 per win, 1 per draw.
export function runRoundRobinLeaderboard(botIds, baseSeed) {
  const table = new Map(botIds.map((id) => [id, { bot: id, played: 0, wins: 0, draws: 0, losses: 0, points: 0, scoreTotal: 0 }]));
  const matches = [];
  for (let i = 0; i < botIds.length; i++) for (let j = 0; j < botIds.length; j++) {
    if (i === j) continue;
    const seed = `${baseSeed}-${botIds[i]}-vs-${botIds[j]}`;
    const duel = runDuelByBotIds(seed, botIds[i], botIds[j]);
    matches.push({ seed, a: botIds[i], b: botIds[j], totals: duel.totals, winner: duel.winner, hash: duel.hash });
    const ra = table.get(botIds[i]), rb = table.get(botIds[j]);
    ra.played++; rb.played++;
    ra.scoreTotal += duel.totals.A; rb.scoreTotal += duel.totals.B;
    if (duel.winner === "draw") { ra.draws++; rb.draws++; ra.points += 1; rb.points += 1; }
    else if (duel.winner === "A") { ra.wins++; rb.losses++; ra.points += 3; }
    else { rb.wins++; ra.losses++; rb.points += 3; }
  }
  const rows = [...table.values()]
    .map((r) => ({ ...r, averageScore: r.played ? r.scoreTotal / r.played : 0 }))
    .sort((x, y) => y.points - x.points || y.averageScore - x.averageScore || x.bot.localeCompare(y.bot));
  return { baseSeed: String(baseSeed), rows, matches };
}

// Version comparison: version X and version Y face the SAME opponents on the SAME seeds.
export function compareBotVersions({ versionX, versionY, opponentIds, seeds }) {
  const perOpponent = [], changedOrders = [];
  let xWins = 0, yWins = 0, draws = 0, xScore = 0, yScore = 0;
  for (const opponentId of opponentIds) {
    let ox = 0, oy = 0, oo = 0;
    for (const seed of seeds) {
      const dx = runDuelByBotIds(seed, versionX, opponentId);
      const dy = runDuelByBotIds(seed, versionY, opponentId);
      ox += dx.totals.A; oy += dy.totals.A; oo += dx.totals.B + dy.totals.B;
      xScore += dx.totals.A; yScore += dy.totals.A;
      if (dx.winner === "A") xWins++; else if (dx.winner === "draw") draws++;
      if (dy.winner === "A") yWins++; else if (dy.winner === "draw") draws++;
      for (let p = 0; p < 2; p++) for (let k = 0; k < ORDERS_PER_DUEL; k++) {
        const rx = dx.playings[p].rounds[k], ry = dy.playings[p].rounds[k];
        const cat = (r, versionId) => (r.winnerBot === versionId ? "version" : r.winnerBot === null ? "nobody" : "opponent");
        if (cat(rx, versionX) !== cat(ry, versionY) || rx.profit !== ry.profit) {
          changedOrders.push({
            opponent: opponentId, seed: String(seed), playing: p + 1, order: k + 1,
            size: rx.size, ceiling: rx.ceiling,
            x: { winner: cat(rx, versionX), profit: rx.profit },
            y: { winner: cat(ry, versionY), profit: ry.profit },
          });
        }
      }
    }
    perOpponent.push({ opponent: opponentId, xScore: ox, yScore: oy, opponentScore: oo, diff: oy - ox });
  }
  return {
    versionX, versionY, opponentIds, seeds: seeds.map(String),
    perOpponent, changedOrders,
    summary: { xWins, yWins, draws, xScore, yScore, diff: yScore - xScore, duelsEach: opponentIds.length * seeds.length },
  };
}
