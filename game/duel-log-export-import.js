// Duel log export / import: a finished duel as portable JSON, replays anywhere.
// Export: exportDuelLogToJson(duel) -> string. Import: importDuelLogFromJson(text)
// validates the shape, recomputes the log hash, and (for built-in bots) re-runs the
// duel from its seed to verify the imported log is exactly what the engine produces.
import { hashDuelLog, runDuelByBotIds } from "./sealed-bid-duel-engine.js";
import { getBotById } from "./bot-interface-and-builtin-bots.js";

export function exportDuelLogToJson(duel) {
  return JSON.stringify(duel, null, 2);
}

export function downloadDuelLogJsonFile(duel) {
  const blob = new Blob([exportDuelLogToJson(duel)], { type: "application/json" });
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = `botarena-duel-seed-${duel.seed}-${duel.hash}.json`;
  a.click();
  URL.revokeObjectURL(url);
}

export function importDuelLogFromJson(text) {
  let duel;
  try { duel = JSON.parse(text); } catch { throw new Error("Import failed: not valid JSON."); }
  if (!duel || duel.format !== "botarena-duel-log/v1") throw new Error('Import failed: format must be "botarena-duel-log/v1".');
  if (typeof duel.seed !== "string" || !duel.bots || !Array.isArray(duel.orders) || duel.orders.length !== 30)
    throw new Error("Import failed: log needs a seed, bots, and exactly 30 orders.");
  if (!Array.isArray(duel.playings) || duel.playings.length !== 2 ||
      duel.playings.some((p) => !Array.isArray(p.rounds) || p.rounds.length !== 30))
    throw new Error("Import failed: log needs 2 playings of 30 rounds (seats swapped).");
  const { hash, ...withoutHash } = duel;
  const recomputedHash = hashDuelLog(withoutHash);
  const hashMatches = recomputedHash === hash;
  let replayVerified = false;
  if (getBotById(duel.bots.A) && getBotById(duel.bots.B)) {
    replayVerified = runDuelByBotIds(duel.seed, duel.bots.A, duel.bots.B).hash === hash;
  }
  return { duel, hashMatches, recomputedHash, replayVerified };
}
