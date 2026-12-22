// BotArena bot interface + built-in deterministic bots.
//
// A BOT IS ONE FUNCTION:  decideBid(visibleState) -> integer bid | null (pass)
// visibleState = {
//   seed, playing (1|2), seat ("A"|"B"), orderIndex (0..29), ordersLeft (incl. current),
//   order: { size (1..5), ceiling (8..28), cost (= 3 * size) },
//   ownBotId, ownCapacity (units left, starts at 24), ownScore,
//   history: revealed rounds of this playing so far,
//   random01: deterministic pseudo-random in [0,1) for this bot/order (seeded, replay-safe)
// }
// A bid is valid only if cost < bid <= ceiling and ownCapacity >= size.
// Lowest valid bid wins the order; a tie goes to Seat A (fixed seat priority).
// The winner spends `size` capacity and earns bid - cost points.

export function defineBot({ id, name, version = "", strategy, decideBid }) {
  return Object.freeze({ id, name, version, strategy, decideBid });
}

const clampBid = (state, bid) => {
  const { size, ceiling, cost } = state.order;
  if (state.ownCapacity < size || ceiling <= cost) return null;
  const b = Math.round(bid);
  return b > cost && b <= ceiling ? b : null;
};

// Sprint: always the cheapest profitable bid (cost + 1). Wins volume, thin margin.
export const sprintBot = defineBot({
  id: "sprint", name: "Sprint", strategy: "Bids cost+1 for maximum volume",
  decideBid: (s) => clampBid(s, s.order.cost + 1),
});

// Marge: bids near the ceiling. Rarely wins, but every win pays a fat margin.
export const margeBot = defineBot({
  id: "marge", name: "Marge", strategy: "Bids near the ceiling for margin",
  decideBid: (s) => clampBid(s, Math.max(s.order.cost + 2, Math.ceil(s.order.ceiling * 0.86))),
});

// Sniper: only enters orders with real headroom, then bids a firm margin.
export const sniperBot = defineBot({
  id: "sniper", name: "Sniper", strategy: "Passes thin orders, firm margin on rich ones",
  decideBid: (s) => (s.order.ceiling - s.order.cost >= 2 * s.order.size
    ? clampBid(s, s.order.cost + Math.ceil(1.5 * s.order.size)) : null),
});

// Taktik v1: margin target grows as capacity gets scarce vs. orders left.
export const taktikV1Bot = defineBot({
  id: "taktik-v1", name: "Taktik", version: "v1",
  strategy: "Margin target adapts to capacity vs. orders left",
  decideBid(s) {
    const scarcity = s.ownCapacity / Math.max(1, s.ordersLeft); // units per remaining order
    const marginPerUnit = scarcity >= 1.6 ? 0.8 : scarcity >= 1.0 ? 1.6 : scarcity >= 0.6 ? 2.4 : 3.4;
    return clampBid(s, s.order.cost + Math.max(1, Math.round(marginPerUnit * s.order.size)));
  },
});

// Taktik v2: v1 + opponent modelling from the revealed history.
// It infers the opponent's remaining capacity from orders the opponent already won:
// if the opponent cannot take this order, bid the ceiling and harvest full margin.
// Otherwise it undercuts the opponent's typical margin per unit — but never below a
// floor, so a cheap volume bot is left to burn its capacity first. Poor orders are
// skipped while capacity is scarce; leftover capacity is burned in the endgame.
export const taktikV2Bot = defineBot({
  id: "taktik-v2", name: "Taktik", version: "v2",
  strategy: "v1 + opponent model + ceiling harvest (improved)",
  decideBid(s) {
    const { size, ceiling, cost } = s.order;
    if (s.ownCapacity < size || ceiling <= cost) return null;
    let opponentSpent = 0, opponentMargins = [];
    for (const r of s.history) {
      if (r.winnerBot && r.winnerBot !== s.ownBotId) opponentSpent += r.size;
      const oppBid = r.bids.find((b) => b.bot !== s.ownBotId);
      if (oppBid && oppBid.valid) opponentMargins.push((oppBid.bid - r.cost) / r.size);
    }
    if (24 - opponentSpent < size) return ceiling;        // unopposed: harvest ceiling
    const headroomPerUnit = (ceiling - cost) / size;
    const scarcity = s.ownCapacity / Math.max(1, s.ordersLeft);
    const endgame = s.ordersLeft <= 7;
    if (!endgame && headroomPerUnit < 1.5 && scarcity < 1.4) return null; // save capacity
    const floor = endgame && scarcity > 1.2 ? 0.4 : scarcity >= 1.4 ? 1.0 : 1.9;
    const typical = opponentMargins.length
      ? opponentMargins.reduce((a, b) => a + b, 0) / opponentMargins.length : 2.6;
    const marginPerUnit = Math.max(floor, Math.min(typical - 0.35, headroomPerUnit));
    return clampBid(s, cost + Math.max(1, Math.round(marginPerUnit * size)));
  },
});

// Zufall-fix: seeded pseudo-random margin. "Fix" = fixed seed, so fully replayable.
export const zufallFixBot = defineBot({
  id: "zufall-fix", name: "Zufall-fix", strategy: "Seeded pseudo-random margin (deterministic)",
  decideBid(s) {
    const { ceiling, cost } = s.order;
    if (s.random01 < 0.12) return null;
    return clampBid(s, cost + 1 + Math.floor(s.random01 * Math.max(1, ceiling - cost)));
  },
});

export const BUILTIN_BOTS = [sprintBot, margeBot, sniperBot, taktikV1Bot, taktikV2Bot, zufallFixBot];
export const listBuiltinBots = () => BUILTIN_BOTS.slice();
export const getBotById = (id) => BUILTIN_BOTS.find((b) => b.id === id) || null;
export const botLabel = (bot) => bot.name + (bot.version ? " " + bot.version : "");
