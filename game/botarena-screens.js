// BotArena screens: Arena (live duel), Replay (from seed), Leaderboard (round-robin),
// Version comparison (X vs Y, same opponents+seeds), Developer (bot interface +
// duel-log JSON export/import). Every screen is driven by sealed-bid-duel-engine.js.
import { BUILTIN_BOTS, getBotById, botLabel } from "./bot-interface-and-builtin-bots.js";
import { runDuelByBotIds, runRoundRobinLeaderboard, compareBotVersions } from "./sealed-bid-duel-engine.js";
import { exportDuelLogToJson, downloadDuelLogJsonFile, importDuelLogFromJson } from "./duel-log-export-import.js";

const app = document.getElementById("app");
const esc = (s) => String(s).replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
const botOptions = (sel) => BUILTIN_BOTS.map((b) =>
  `<option value="${b.id}"${b.id === sel ? " selected" : ""}>${esc(botLabel(b))}</option>`).join("");
const flatRounds = (duel) => duel.playings.flatMap((p) => p.rounds);

// Competitor view (A = first picked bot, B = second) after `step` revealed rounds.
// Playing 1 seats are [A,B]; playing 2 seats are swapped [B,A].
function stateAtStep(duel, step) {
  const rounds = flatRounds(duel);
  const revealed = rounds.slice(0, step);
  const score = { A: 0, B: 0 };
  let capacity = { A: 24, B: 24 };
  for (const r of revealed) {
    if (r.winnerSeat) {
      const comp = r.playing === 1 ? r.winnerSeat : (r.winnerSeat === "A" ? "B" : "A");
      score[comp] += r.profit;
    }
  }
  const current = step > 0 ? rounds[step - 1] : rounds[0];
  const lastOfPlaying = [...revealed].reverse().find((r) => r.playing === current.playing);
  if (lastOfPlaying) {
    capacity = current.playing === 1
      ? { A: lastOfPlaying.capacitiesAfter[0], B: lastOfPlaying.capacitiesAfter[1] }
      : { A: lastOfPlaying.capacitiesAfter[1], B: lastOfPlaying.capacitiesAfter[0] };
  }
  return { rounds, current, revealed: step > 0, score, capacity };
}

function botCard(duel, comp, st) {
  const bot = getBotById(duel.bots[comp]);
  const r = st.current;
  const seatIdx = r.playing === 1 ? (comp === "A" ? 0 : 1) : (comp === "A" ? 1 : 0);
  const judged = r.bids[seatIdx];
  const isWinner = st.revealed && r.winnerSeat === judged.seat;
  const bidHtml = !st.revealed ? "•••"
    : judged.bid === null ? "PASS" : judged.bid;
  const note = !st.revealed ? "sealed bid"
    : judged.valid ? (isWinner ? `wins · profit +${r.profit}` : "valid, but beaten")
    : judged.bid === null ? "passed — no bid" : `invalid: ${esc(judged.reason)}`;
  return `<div class="bot ${comp.toLowerCase()}${isWinner ? " win" : ""}">
    <div class="seat">SEAT ${judged.seat} · COMPETITOR ${comp}</div>
    <div class="botname">${esc(botLabel(bot))}</div>
    <div class="strat">${esc(bot.strategy)}</div>
    <div class="bidlabel">SEALED BID (POINTS)</div>
    <div class="bid">${bidHtml}</div>
    <div class="profit">${isWinner ? "+" + r.profit + " pts" : ""}</div>
    <div class="muted">${note}</div>
    <div class="nums">
      <div><div class="v">${st.score[comp]}</div><div class="k">SCORE</div></div>
      <div><div class="v">${st.capacity[comp]}<small style="font-size:18px;color:#93a5d8"> / 24</small></div><div class="k">CAPACITY LEFT</div></div>
    </div>
    <div class="capbar"><i style="width:${(st.capacity[comp] / 24) * 100}%"></i></div>
  </div>`;
}

function versusHtml(duel, step) {
  const st = stateAtStep(duel, step);
  const r = st.current;
  const blocks = "▰".repeat(r.size) + "▱".repeat(5 - r.size);
  const finished = step >= 60;
  const why = finished
    ? `Duel finished — ${duel.winner === "draw" ? "draw" : esc(botLabel(getBotById(duel.bots[duel.winner]))) + " wins"} ${duel.totals.A} : ${duel.totals.B} over both playings.`
    : st.revealed ? esc(r.why)
    : "Bids are sealed. Step forward to reveal order 1.";
  const dots = duel.playings[r.playing - 1].rounds.map((x, i) => {
    const idx = (r.playing - 1) * 30 + i;
    const cls = idx >= step ? "" : x.winnerSeat === null ? "none"
      : ((x.playing === 1 ? x.winnerSeat : (x.winnerSeat === "A" ? "B" : "A")) === "A" ? "a" : "b");
    return `<i class="${cls}${idx === step - 1 ? " now" : ""}"></i>`;
  }).join("");
  return `<div class="versus">${botCard(duel, "A", st)}
    <div class="order">
      <div class="k">PLAYING ${r.playing} / 2 · ORDER ${r.index + 1} / 30</div>
      <div class="big">${r.size} <small style="font-size:22px">units</small></div>
      <div style="font-size:26px;letter-spacing:3px;color:#ffd166">${blocks}</div>
      <div class="sub">price ceiling <b>${r.ceiling}</b> pts<br>cost <b>${r.cost}</b> pts (3 × ${r.size})<br>
      ${r.ceiling > r.cost ? `valid bid <b>${r.cost + 1}–${r.ceiling}</b>` : "<b>no valid bid possible</b> (ceiling ≤ cost)"}</div>
    </div>${botCard(duel, "B", st)}</div>
    <div class="why${st.revealed || finished ? "" : " neutral"}">${why}</div>
    <div class="dots">${dots}</div>`;
}

function playbarHtml(step, playing) {
  return `<div class="playbar">
    <button class="btn alt" data-act="back" ${step <= 0 ? "disabled" : ""}>◀ Step back</button>
    <button class="btn" data-act="play">${playing ? "❚❚ Pause" : "▶ Play"}</button>
    <button class="btn alt" data-act="fwd" ${step >= 60 ? "disabled" : ""}>Step forward ▶</button>
    <div class="progress"><i style="width:${(step / 60) * 100}%"></i></div>
    <div style="font-size:19px;font-weight:800">Order ${Math.min(step, 60)} / 60</div>
  </div>`;
}

// ---------------- Arena (live duel) ----------------
const arena = { a: "taktik-v2", b: "marge", seed: "duel-42", step: 0, playing: false, timer: null, duel: null };
function arenaNewDuel() { arena.duel = runDuelByBotIds(arena.seed, arena.a, arena.b); }
function renderArena() {
  if (!arena.duel) arenaNewDuel();
  app.innerHTML = `<div class="controls">
      <div><label>Bot A</label><select id="selA">${botOptions(arena.a)}</select></div>
      <div><label>Bot B</label><select id="selB">${botOptions(arena.b)}</select></div>
      <div><label>Seed</label><input type="text" id="seedIn" value="${esc(arena.seed)}" size="12"></div>
      <button class="btn" data-act="new">New duel</button>
      <button class="btn alt" data-act="random">Random seed</button>
      <button class="btn alt" data-act="toReplay">Open in Replay</button>
    </div>
    ${versusHtml(arena.duel, arena.step)}
    ${playbarHtml(arena.step, arena.playing)}
    <div class="seedline">seed <span class="seedhash">${esc(arena.duel.seed)}</span> · log hash <span class="seedhash">#${arena.duel.hash}</span></div>`;
  wireStepControls(arena, renderArena);
  app.querySelector('[data-act="new"]').onclick = () => {
    arena.a = app.querySelector("#selA").value; arena.b = app.querySelector("#selB").value;
    arena.seed = app.querySelector("#seedIn").value.trim() || "duel-42";
    arena.step = 0; arena.playing = false; arenaNewDuel(); renderArena();
  };
  app.querySelector('[data-act="random"]').onclick = () => {
    arena.seed = "duel-" + Math.floor(Math.random() * 100000);
    arena.step = 0; arenaNewDuel(); renderArena();
  };
  app.querySelector('[data-act="toReplay"]').onclick = () => {
    Object.assign(replay, { a: arena.a, b: arena.b, seed: arena.seed, step: arena.step, duel: arena.duel, imported: false });
    show("replay");
  };
}

function wireStepControls(state, rerender) {
  const stop = () => { state.playing = false; clearInterval(state.timer); };
  app.querySelector('[data-act="back"]').onclick = () => { stop(); state.step = Math.max(0, state.step - 1); rerender(); };
  app.querySelector('[data-act="fwd"]').onclick = () => { stop(); state.step = Math.min(60, state.step + 1); rerender(); };
  app.querySelector('[data-act="play"]').onclick = () => {
    if (state.playing) { stop(); rerender(); return; }
    if (state.step >= 60) state.step = 0;
    state.playing = true;
    state.timer = setInterval(() => {
      state.step++;
      if (state.step >= 60) stop();
      rerender();
    }, 850);
    rerender();
  };
}

// ---------------- Replay (open any finished duel from its seed) ----------------
const replay = { a: "taktik-v2", b: "marge", seed: "duel-42", step: 36, playing: false, timer: null, duel: null, imported: false };
function renderReplay() {
  if (!replay.duel) replay.duel = runDuelByBotIds(replay.seed, replay.a, replay.b);
  const d = replay.duel;
  const logRows = flatRounds(d).map((r, i) => {
    const winner = r.winnerBot ? esc(botLabel(getBotById(r.winnerBot))) : "nobody";
    return `<div data-row="${i + 1}" class="${i + 1 === replay.step ? "now" : ""}">
      P${r.playing} #${r.index + 1} · size ${r.size} · ceiling ${r.ceiling} · bids ${r.bids.map((b) => b.bid ?? "pass").join(" vs ")} → <b>${winner}</b>${r.winnerSeat ? " +" + r.profit : ""}</div>`;
  }).join("");
  app.innerHTML = `<div class="controls">
      <div><label>Bot A</label><select id="selA">${botOptions(replay.a)}</select></div>
      <div><label>Bot B</label><select id="selB">${botOptions(replay.b)}</select></div>
      <div><label>Seed of finished duel</label><input type="text" id="seedIn" value="${esc(replay.seed)}" size="14"></div>
      <button class="btn" data-act="load">Load replay from seed</button>
      <span class="muted">${replay.imported ? "Imported duel log (verified below in Developer)." : "Same seed + same bots = identical log, every time."}</span>
    </div>
    <div class="huge-seed">seed <span class="seedhash">${esc(d.seed)}</span> · hash <span class="seedhash">#${d.hash}</span></div>
    <div style="text-align:center" class="muted">Final: ${esc(botLabel(getBotById(d.bots.A)))} <b style="color:#fff">${d.totals.A}</b> : <b style="color:#fff">${d.totals.B}</b> ${esc(botLabel(getBotById(d.bots.B)))} — ${d.winner === "draw" ? "draw" : esc(botLabel(getBotById(d.bots[d.winner]))) + " wins"}</div>
    ${versusHtml(d, replay.step)}
    ${playbarHtml(replay.step, replay.playing)}
    <h3>Why each order was won or lost — full log (click a row)</h3>
    <div class="log">${logRows}</div>`;
  wireStepControls(replay, renderReplay);
  app.querySelector('[data-act="load"]').onclick = () => {
    replay.a = app.querySelector("#selA").value; replay.b = app.querySelector("#selB").value;
    replay.seed = app.querySelector("#seedIn").value.trim() || "duel-42";
    replay.duel = runDuelByBotIds(replay.seed, replay.a, replay.b);
    replay.imported = false; replay.step = 0; renderReplay();
  };
  app.querySelectorAll("[data-row]").forEach((el) => el.onclick = () => { replay.step = Number(el.dataset.row); renderReplay(); });
  const logBox = app.querySelector(".log"), now = app.querySelector(".log .now");
  if (logBox && now) logBox.scrollTop = Math.max(0, now.offsetTop - logBox.offsetTop - 110);
}

// ---------------- Leaderboard (round-robin) ----------------
const league = { seed: "2026" };
function renderLeaderboard() {
  const lb = runRoundRobinLeaderboard(BUILTIN_BOTS.map((b) => b.id), league.seed);
  const rows = lb.rows.map((r, i) => `<tr class="${i === 0 ? "first" : ""}">
    <td>${i + 1}</td><td>${esc(botLabel(getBotById(r.bot)))}<div class="muted" style="font-size:14px">${esc(getBotById(r.bot).strategy)}</div></td>
    <td>${r.played}</td><td>${r.wins}</td><td>${r.draws}</td><td>${r.losses}</td>
    <td class="pts">${r.points}</td><td>${r.averageScore.toFixed(1)}</td></tr>`).join("");
  app.innerHTML = `<h2>Leaderboard — round-robin league</h2>
    <div class="controls">
      <div><label>League seed</label><input type="text" id="seedIn" value="${esc(league.seed)}" size="10"></div>
      <button class="btn" data-act="run">Run league</button>
      <span class="muted">${lb.matches.length} duels: every pair meets in <b>both seat orders</b> (A-vs-B and B-vs-A), each duel played twice with seats swapped. League points: <b>3</b> per win, <b>1</b> per draw.</span>
    </div>
    <table><tr><th>#</th><th>BOT</th><th>PLAYED</th><th>W</th><th>D</th><th>L</th><th>LEAGUE PTS</th><th>AVG SCORE</th></tr>${rows}</table>
    <p class="muted">Deterministic: league seed <span class="seedhash">${esc(lb.baseSeed)}</span> always produces this table.</p>`;
  app.querySelector('[data-act="run"]').onclick = () => {
    league.seed = app.querySelector("#seedIn").value.trim() || "2026"; renderLeaderboard();
  };
}

// ---------------- Version comparison (X vs Y) ----------------
const compare = { x: "taktik-v1", y: "taktik-v2", seedBase: "bot" };
function renderCompare() {
  const opponentIds = ["sprint", "marge", "zufall-fix"];
  const seeds = [1, 2, 3].map((n) => `${compare.seedBase}-${n}`);
  const cmp = compareBotVersions({ versionX: compare.x, versionY: compare.y, opponentIds, seeds });
  const s = cmp.summary;
  const perOpp = cmp.perOpponent.map((r) => `<tr><td>${esc(botLabel(getBotById(r.opponent)))}</td>
    <td>${r.xScore}</td><td>${r.yScore}</td><td style="color:${r.diff >= 0 ? "#34d399" : "#fb7185"}">${r.diff >= 0 ? "+" : ""}${r.diff}</td></tr>`).join("");
  const changed = cmp.changedOrders.slice(0, 8).map((c) =>
    `<div>P${c.playing} order ${c.order} vs ${esc(botLabel(getBotById(c.opponent)))} (seed ${esc(c.seed)}, size ${c.size}, ceiling ${c.ceiling}): ${esc(botLabel(getBotById(compare.x)))} → ${c.x.winner} (+${c.x.profit}) · ${esc(botLabel(getBotById(compare.y)))} → ${c.y.winner} (+${c.y.profit})</div>`).join("");
  app.innerHTML = `<h2>Version comparison — same opponents, same seeds</h2>
    <div class="controls">
      <div><label>Version X</label><select id="selX">${botOptions(compare.x)}</select></div>
      <div><label>Version Y</label><select id="selY">${botOptions(compare.y)}</select></div>
      <div><label>Seed base (3 seeds)</label><input type="text" id="seedIn" value="${esc(compare.seedBase)}" size="10"></div>
      <button class="btn" data-act="run">Compare</button>
      <span class="muted">Opponents: Sprint, Marge, Zufall-fix · seeds ${seeds.map(esc).join(", ")} · ${s.duelsEach} duels each</span>
    </div>
    <div class="bigdiff">
      <div class="scorecard"><div class="k">${esc(botLabel(getBotById(compare.x)))} — total · ${s.xWins} duel wins</div><div class="v">${s.xScore}</div></div>
      <div class="diffcard"><div class="k" style="font-size:17px;font-weight:800;color:#a7f3d0">DIFFERENCE (Y − X)</div><div class="v">${s.diff >= 0 ? "+" : ""}${s.diff}</div></div>
      <div class="scorecard"><div class="k">${esc(botLabel(getBotById(compare.y)))} — total · ${s.yWins} duel wins</div><div class="v">${s.yScore}</div></div>
    </div>
    <table><tr><th>OPPONENT</th><th>${esc(botLabel(getBotById(compare.x)).toUpperCase())}</th><th>${esc(botLabel(getBotById(compare.y)).toUpperCase())}</th><th>DIFF</th></tr>${perOpp}</table>
    <h3>${cmp.changedOrders.length} orders changed result between versions (first 8)</h3>
    <div class="log" style="max-height:240px">${changed}</div>`;
  app.querySelector('[data-act="run"]').onclick = () => {
    compare.x = app.querySelector("#selX").value; compare.y = app.querySelector("#selY").value;
    compare.seedBase = app.querySelector("#seedIn").value.trim() || "bot"; renderCompare();
  };
}

// ---------------- Developer (bot interface + export/import) ----------------
const dev = { status: "", statusClass: "", json: "" };
function renderDeveloper() {
  if (!arena.duel) arenaNewDuel();
  app.innerHTML = `<h2>Developer — write a bot, export &amp; import duel logs</h2>
    <p>A bot is <b>one JavaScript function</b>. It receives only the visible state and returns
    an integer bid, or <code>null</code> to pass. It never sees the opponent's current bid.</p>
    <pre>// bot-interface-and-builtin-bots.js — defineBot({ id, name, strategy, decideBid })
export const myBot = defineBot({
  id: "my-bot", name: "MyBot", strategy: "Bid cost + 2 when rich",
  decideBid(visibleState) {
    const { order, ownCapacity } = visibleState;
    if (ownCapacity &lt; order.size) return null;          // pass
    const bid = order.cost + 2;
    return bid &lt;= order.ceiling ? bid : null;           // valid: cost &lt; bid ≤ ceiling
  }
});
// visibleState = { seed, playing, seat, orderIndex, ordersLeft,
//   order: { size, ceiling, cost }, ownBotId, ownCapacity, ownScore,
//   history: revealed rounds so far, random01: seeded pseudo-random in [0,1) }</pre>
    <p>Add it to <code>BUILTIN_BOTS</code> and it appears in Arena, Replay, Leaderboard and Compare.
    Built-ins: ${BUILTIN_BOTS.map((b) => esc(botLabel(b))).join(" · ")}.</p>
    <h3>Duel log JSON — export / import</h3>
    <p class="muted">Current arena duel: seed <span class="seedhash">${esc(arena.duel.seed)}</span> · hash <span class="seedhash">#${arena.duel.hash}</span>.
    Export it, then import the JSON here (paste or file) to replay it anywhere — import recomputes the hash and re-runs the duel from its seed to verify.</p>
    <div class="controls">
      <button class="btn" data-act="download">Download duel log JSON</button>
      <button class="btn alt" data-act="show">Show JSON below</button>
      <div><label>Import from file</label><input type="file" id="fileIn" accept=".json,application/json"></div>
      <button class="btn" data-act="import">Import pasted JSON &amp; replay</button>
    </div>
    <textarea id="jsonBox" placeholder="Paste a botarena-duel-log/v1 JSON here, or press Show JSON">${esc(dev.json)}</textarea>
    <div class="status ${dev.statusClass}">${esc(dev.status)}</div>`;
  const doImport = (text) => {
    try {
      const { duel, hashMatches, replayVerified } = importDuelLogFromJson(text);
      dev.status = `Imported seed ${duel.seed} (#${duel.hash}) — hash ${hashMatches ? "matches" : "MISMATCH"}, replay from seed ${replayVerified ? "verified identical" : "not verified (unknown bots)"}. Opening Replay…`;
      dev.statusClass = hashMatches ? "ok" : "err";
      Object.assign(replay, { a: duel.bots.A, b: duel.bots.B, seed: duel.seed, step: 0, duel, imported: true });
      renderDeveloper();
      setTimeout(() => show("replay"), 900);
    } catch (err) { dev.status = err.message; dev.statusClass = "err"; renderDeveloper(); }
  };
  app.querySelector('[data-act="download"]').onclick = () => downloadDuelLogJsonFile(arena.duel);
  app.querySelector('[data-act="show"]').onclick = () => { dev.json = exportDuelLogToJson(arena.duel); renderDeveloper(); };
  app.querySelector('[data-act="import"]').onclick = () => doImport(app.querySelector("#jsonBox").value);
  app.querySelector("#fileIn").onchange = async (e) => { if (e.target.files[0]) doImport(await e.target.files[0].text()); };
}

// ---------------- routing (deep links: #arena?seed=..&a=..&b=..&step=..) ----------------
const SCREENS = { arena: renderArena, replay: renderReplay, leaderboard: renderLeaderboard, compare: renderCompare, developer: renderDeveloper };
let current = "arena";
function show(name) {
  current = name;
  document.querySelectorAll("#nav button").forEach((b) => b.classList.toggle("on", b.dataset.screen === name));
  SCREENS[name]();
}
document.getElementById("nav").innerHTML = Object.keys(SCREENS).map((n) =>
  `<button data-screen="${n}">${n[0].toUpperCase() + n.slice(1)}</button>`).join("");
document.querySelectorAll("#nav button").forEach((b) => b.onclick = () => {
  clearInterval(arena.timer); clearInterval(replay.timer); arena.playing = replay.playing = false;
  show(b.dataset.screen);
});

(function initFromHash() {
  const [name, query] = location.hash.replace(/^#/, "").split("?");
  const q = new URLSearchParams(query || "");
  if (q.get("a") && getBotById(q.get("a"))) arena.a = replay.a = q.get("a");
  if (q.get("b") && getBotById(q.get("b"))) arena.b = replay.b = q.get("b");
  if (q.get("seed")) arena.seed = replay.seed = league.seed = q.get("seed");
  if (q.get("step")) arena.step = replay.step = Math.max(0, Math.min(60, Number(q.get("step")) || 0));
  show(SCREENS[name] ? name : "arena");
})();
