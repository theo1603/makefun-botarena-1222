// BotArena screens: Arena (live duel), Replay, Leaderboard, Version comparison,
// Developer (bot interface docs + duel-log JSON export/import + add-a-bot).
// Every screen is driven by the real engine in engine.js — no hard-coded results.

import {
  builtinBots, runDuel, runRoundRobin, compareBotVersions,
  exportDuelLogJson, importDuelLogJson, makeCustomBot, START_CAPACITY,
} from './engine.js';

const $ = (sel) => document.querySelector(sel);
const esc = (s) => String(s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const roster = [...builtinBots];
const botById = (id) => roster.find((b) => b.id === id) ?? roster[0];
const params = new URLSearchParams(location.search);

// ---------- shared bits ----------

function botOptions(selectedId) {
  return roster.map((b) => `<option value="${b.id}"${b.id === selectedId ? ' selected' : ''}>${esc(b.name)}</option>`).join('');
}

function seedHashBanner(log, huge = false) {
  return `<div class="seedhash${huge ? ' huge' : ''}">
    <span><span class="lbl">Seed</span><br><span class="val">${esc(log.seed)}</span></span>
    <span><span class="lbl">Duel-log hash</span><br><span class="val">#${log.hash}</span></span>
    <span class="note">Same seed + same bots ⇒ identical log &amp; hash, on any machine.<br>
    ${esc(log.bots[0].name)} vs ${esc(log.bots[1].name)} · final ${log.finalScores[log.bots[0].id]} : ${log.finalScores[log.bots[1].id]}${log.winnerId ? ` · ${esc(log.bots.find((b) => b.id === log.winnerId).name)} wins` : ' · draw'}</span>
  </div>`;
}

function bidBox(log, entry, botId) {
  if (!entry) return `<div class="bid-box"><span class="tag lose">Sealed bid</span><br><span class="bid">?</span></div>`;
  const bid = entry.bids[botId];
  if (bid === null) return `<div class="bid-box"><span class="tag lose">Passed</span><br><span class="bid">—</span></div>`;
  if (!entry.valid[botId]) return `<div class="bid-box"><span class="tag bad">Invalid bid</span><br><span class="bid">${bid}</span></div>`;
  const won = entry.winnerId === botId;
  return `<div class="bid-box"><span class="tag ${won ? 'win' : 'lose'}">${won ? `★ Wins order · +${entry.earn} pts` : 'Outbid'}</span><br><span class="bid">${bid}</span> <span class="muted">pts</span></div>`;
}

function botCard(log, entry, botId, side) {
  const bot = botById(botId);
  const seat = entry ? entry.seatIds.indexOf(botId) + 1 : side === 'a' ? 1 : 2;
  const score = entry ? entry.scoreAfter[botId] : 0;
  const cap = entry ? entry.capacityAfter[botId] : START_CAPACITY;
  const isWinner = entry && entry.winnerId === botId;
  return `<div class="bot-card ${side}${isWinner ? ' winner' : ''}">
    <div class="seat">Seat ${seat}${seat === 1 ? ' · wins ties' : ''}</div>
    <h2>${esc(bot.name)}</h2>
    <div class="blurb">${esc(bot.blurb)}</div>
    <div class="big-score">${score}</div>
    <div class="score-lbl">points</div>
    <div class="capbar"><div style="width:${(cap / START_CAPACITY) * 100}%"></div></div>
    <div class="cap-txt">Capacity left: <strong>${cap}</strong> / ${START_CAPACITY} units</div>
    ${bidBox(log, entry, botId)}
  </div>`;
}

function orderStrip(log, step, leg, onPick) {
  const [aId, bId] = [log.bots[0].id, log.bots[1].id];
  const cells = log.entries
    .filter((e) => e.leg === leg)
    .map((e) => {
      const revealed = e.step <= step;
      const cls = !revealed ? '' : e.winnerId === aId ? 'won-a' : e.winnerId === bId ? 'won-b' : 'nobody';
      const now = e.step === step ? ' now' : '';
      const label = revealed ? (e.winnerId ? `+${e.earn}` : '·') : e.order.index;
      return `<div class="cell ${cls}${now}" data-step="${e.step}" title="Order ${e.order.index}: size ${e.order.size}, ceiling ${e.order.ceiling}">${label}</div>`;
    })
    .join('');
  return `<div class="strip"><h3>Leg ${leg}${leg === 2 ? ' — seats swapped, same 30 orders' : ''}</h3>
    <div class="cells" data-strip="${onPick}">${cells}</div></div>`;
}

function stripLegend(log) {
  return `<div class="legend">Cell = one order, number = points earned by its winner.
    <span class="dot" style="background:#164e63"></span>${esc(log.bots[0].name)}
    <span class="dot" style="background:#500f36"></span>${esc(log.bots[1].name)}
    <span class="dot" style="background:#1f2436"></span>nobody · click a cell to jump there</div>`;
}

function duelView(log, step, transportHtml) {
  const entry = step > 0 ? log.entries[step - 1] : null;
  const next = step < log.entries.length ? log.entries[step] : null;
  const shown = entry ?? next;
  const finished = step >= log.entries.length;
  const verdict = finished
    ? log.winnerId
      ? `🏆 ${esc(log.bots.find((b) => b.id === log.winnerId).name)} wins the duel ${log.finalScores[log.bots[0].id]} : ${log.finalScores[log.bots[1].id]}`
      : `🤝 Draw ${log.finalScores[log.bots[0].id]} : ${log.finalScores[log.bots[1].id]}`
    : entry
      ? esc(entry.why)
      : 'Press ▶ Play or Step to reveal the first sealed bids.';
  return `<div class="duel-grid">
    ${botCard(log, entry, log.bots[0].id, 'a')}
    <div class="order-card">
      <div class="leg">Leg ${shown.leg} of 2${shown.leg === 2 ? ' · seats swapped' : ''}</div>
      <div class="ord">Order ${shown.order.index} / 30</div>
      <div class="order-facts">
        <div class="fact"><div class="n">${shown.order.size}</div><div class="t">size (units)</div></div>
        <div class="fact"><div class="n">${shown.order.ceiling}</div><div class="t">ceiling (pts)</div></div>
        <div class="fact"><div class="n">${3 * shown.order.size}</div><div class="t">cost (3/unit)</div></div>
      </div>
      <div class="why">${finished ? `<span class="verdict">${verdict}</span>` : verdict}</div>
      ${transportHtml}
      <div class="progress">step ${step} / 60 · leg ${shown.leg}, order ${shown.order.index}</div>
    </div>
    ${botCard(log, entry, log.bots[1].id, 'b')}
  </div>
  ${orderStrip(log, step, 1, 'x')}${orderStrip(log, step, 2, 'x')}${stripLegend(log)}`;
}

// ---------- Arena ----------

const arena = {
  aId: params.get('a') || 'sparsam',
  bId: params.get('b') || 'marge',
  seed: params.get('seed') || '31337',
  step: Number(params.get('step') || 44),
  timer: null,
  log: null,
};
arena.log = runDuel(arena.seed, botById(arena.aId), botById(arena.bId));
arena.step = Math.max(0, Math.min(60, arena.step));

function renderArena() {
  const playing = arena.timer !== null;
  $('#screen-arena').innerHTML = `
    <div class="controls">
      <div class="field"><label>Bot A (Seat 1 in leg 1)</label><select id="arena-a">${botOptions(arena.aId)}</select></div>
      <div class="field"><label>Bot B (Seat 2 in leg 1)</label><select id="arena-b">${botOptions(arena.bId)}</select></div>
      <div class="field"><label>Seed</label><input id="arena-seed" class="seed" value="${esc(arena.seed)}"></div>
      <button class="action" id="arena-new">⚔ New duel</button>
      <button class="ghost" id="arena-random">🎲 Random seed</button>
      <button class="ghost" id="arena-to-replay">Open in Replay →</button>
    </div>
    ${seedHashBanner(arena.log)}
    ${duelView(arena.log, arena.step, `<div class="transport">
      <button class="ghost" id="t-start" title="Back to start">⏮</button>
      <button class="ghost" id="t-back" title="Step back">◀ Step</button>
      <button class="action" id="t-play">${playing ? '⏸ Pause' : '▶ Play'}</button>
      <button class="ghost" id="t-fwd" title="Step forward">Step ▶</button>
      <button class="ghost" id="t-end" title="To the end">⏭</button>
    </div>`)}`;
  const restart = () => {
    stopArena();
    arena.aId = $('#arena-a').value; arena.bId = $('#arena-b').value;
    arena.seed = $('#arena-seed').value.trim() || '31337';
    arena.log = runDuel(arena.seed, botById(arena.aId), botById(arena.bId));
    arena.step = 0; renderArena();
  };
  $('#arena-new').onclick = restart;
  $('#arena-a').onchange = restart;
  $('#arena-b').onchange = restart;
  $('#arena-seed').onchange = restart;
  $('#arena-random').onclick = () => { $('#arena-seed').value = String(Math.floor(Math.random() * 900000 + 100000)); restart(); };
  $('#arena-to-replay').onclick = () => { loadReplay(arena.log, arena.step); switchTab('replay'); };
  $('#t-start').onclick = () => { stopArena(); arena.step = 0; renderArena(); };
  $('#t-back').onclick = () => { stopArena(); arena.step = Math.max(0, arena.step - 1); renderArena(); };
  $('#t-fwd').onclick = () => { stopArena(); arena.step = Math.min(60, arena.step + 1); renderArena(); };
  $('#t-end').onclick = () => { stopArena(); arena.step = 60; renderArena(); };
  $('#t-play').onclick = () => {
    if (arena.timer) { stopArena(); renderArena(); return; }
    if (arena.step >= 60) arena.step = 0;
    arena.timer = setInterval(() => {
      arena.step += 1;
      if (arena.step >= 60) stopArena();
      renderArena();
    }, 650);
    renderArena();
  };
  document.querySelectorAll('#screen-arena .cell').forEach((c) => {
    c.onclick = () => { stopArena(); arena.step = Number(c.dataset.step); renderArena(); };
  });
}
function stopArena() { if (arena.timer) { clearInterval(arena.timer); arena.timer = null; } }

// ---------- Replay ----------

const replay = { log: arena.log, step: 41 };

function loadReplay(log, step = 41) {
  replay.log = log;
  replay.step = Math.max(0, Math.min(60, step));
  renderReplay();
}

function renderReplay() {
  const log = replay.log;
  const entry = replay.step > 0 ? log.entries[replay.step - 1] : null;
  const rows = log.entries.map((e) => {
    const name = (id) => esc(log.bots.find((b) => b.id === id)?.name ?? id);
    const bid = (id) => (e.bids[id] === null ? 'pass' : e.valid[id] ? e.bids[id] : `${e.bids[id]} ✗`);
    return `<tr class="clickable${e.step === replay.step ? ' now' : ''}" data-step="${e.step}">
      <td>${e.step}</td><td>Leg ${e.leg} · #${e.order.index}</td><td>${e.order.size}</td><td>${e.order.ceiling}</td>
      <td>${name(e.seatIds[0])}: ${bid(e.seatIds[0])}</td><td>${name(e.seatIds[1])}: ${bid(e.seatIds[1])}</td>
      <td>${e.winnerId ? `${name(e.winnerId)} +${e.earn}` : 'nobody'}</td>
      <td class="mono">${e.scoreAfter[log.bots[0].id]} : ${e.scoreAfter[log.bots[1].id]}</td></tr>`;
  }).join('');
  $('#screen-replay').innerHTML = `
    <div class="controls">
      <div class="field"><label>Bot A</label><select id="rep-a">${botOptions(log.bots[0].id)}</select></div>
      <div class="field"><label>Bot B</label><select id="rep-b">${botOptions(log.bots[1].id)}</select></div>
      <div class="field"><label>Seed</label><input id="rep-seed" class="seed" value="${esc(log.seed)}"></div>
      <button class="action" id="rep-open">⏪ Open replay from seed</button>
      <span class="muted">Any finished duel reopens exactly from its seed — verify the hash matches.</span>
    </div>
    ${seedHashBanner(log, true)}
    ${duelView(log, replay.step, `<div class="transport">
      <button class="ghost" id="r-back">◀ Prev order</button>
      <button class="ghost" id="r-fwd">Next order ▶</button>
    </div>
    <input type="range" id="r-slider" min="0" max="60" value="${replay.step}" aria-label="Replay position">`)}
    <h3 style="margin:16px 0 8px">Full duel log — click any row to jump there${entry ? ` · now at step ${entry.step}: ${esc(entry.why)}` : ''}</h3>
    <div class="scroll"><table>
      <tr><th>Step</th><th>Order</th><th>Size</th><th>Ceiling</th><th>Seat 1 bid</th><th>Seat 2 bid</th><th>Winner</th><th>Score A : B</th></tr>
      ${rows}
    </table></div>`;
  $('#rep-open').onclick = () => {
    const seed = $('#rep-seed').value.trim() || '31337';
    loadReplay(runDuel(seed, botById($('#rep-a').value), botById($('#rep-b').value)), 1);
  };
  $('#r-back').onclick = () => { replay.step = Math.max(0, replay.step - 1); renderReplay(); };
  $('#r-fwd').onclick = () => { replay.step = Math.min(60, replay.step + 1); renderReplay(); };
  $('#r-slider').oninput = (ev) => { replay.step = Number(ev.target.value); renderReplay(); };
  document.querySelectorAll('#screen-replay .cell, #screen-replay tr.clickable').forEach((c) => {
    c.onclick = () => { replay.step = Number(c.dataset.step); renderReplay(); };
  });
}

// ---------- Leaderboard ----------

const board = { seedBase: params.get('seed') || '31337', result: null };

function renderLeaderboard() {
  if (!board.result) board.result = runRoundRobin(roster, board.seedBase);
  const { rows, duels } = board.result;
  const medals = ['🥇', '🥈', '🥉'];
  $('#screen-leaderboard').innerHTML = `
    <div class="controls">
      <div class="field"><label>League seed base</label><input id="lb-seed" class="seed" value="${esc(board.seedBase)}"></div>
      <button class="action" id="lb-run">🏆 Run round-robin</button>
      <span class="muted">${roster.length} bots · every pair duels in <strong>both seat orders</strong> · ${duels.length} duels · 3 pts per win, 1 per draw · each duel is 30 orders × 2 legs</span>
    </div>
    <table>
      <tr><th>#</th><th class="left">Bot</th><th>Played</th><th>Wins</th><th>Draws</th><th>Losses</th><th>League points</th><th>Avg score / duel</th><th>Total score</th></tr>
      ${rows.map((r, i) => `<tr>
        <td class="rank">${medals[i] ?? i + 1}</td>
        <td class="left"><strong>${esc(r.bot.name)}</strong><br><span class="muted" style="font-size:12.5px">${esc(r.bot.blurb)}</span></td>
        <td>${r.played}</td><td>${r.wins}</td><td>${r.draws}</td><td>${r.losses}</td>
        <td class="rank">${r.points}</td><td>${r.avgScore.toFixed(1)}</td><td>${r.scoreTotal}</td></tr>`).join('')}
    </table>
    <p class="muted">Deterministic: re-running with the same seed base reproduces this table exactly. Add your own bot on the Developer page and it joins the league.</p>`;
  $('#lb-run').onclick = () => {
    board.seedBase = $('#lb-seed').value.trim() || '31337';
    board.result = runRoundRobin(roster, board.seedBase);
    renderLeaderboard();
  };
}

// ---------- Version comparison ----------

const versions = { xId: 'taktik-v1', yId: 'taktik-v2', seedBase: params.get('seed') || '31337', result: null };

function renderVersions() {
  if (!versions.result) runVersions();
  const r = versions.result;
  const verdict = r.diff > 0
    ? `${esc(r.botY.name)} scores <span class="pos">+${r.diff}</span> more than ${esc(r.botX.name)} on identical tasks`
    : r.diff < 0
      ? `${esc(r.botY.name)} scores <span class="neg">${r.diff}</span> less than ${esc(r.botX.name)} on identical tasks`
      : 'Identical totals on identical tasks';
  $('#screen-versions').innerHTML = `
    <div class="controls">
      <div class="field"><label>Version X (old)</label><select id="v-x">${botOptions(versions.xId)}</select></div>
      <div class="field"><label>Version Y (new)</label><select id="v-y">${botOptions(versions.yId)}</select></div>
      <div class="field"><label>Seed base</label><input id="v-seed" class="seed" value="${esc(versions.seedBase)}"></div>
      <button class="action" id="v-run">⇄ Compare versions</button>
      <span class="muted">Both versions face the <strong>same 3 opponents</strong> on the <strong>same seeds</strong> — only the bot changes.</span>
    </div>
    <div class="seedhash"><span><span class="lbl">Verdict</span><br><span class="val" style="font-size:26px">${verdict}</span></span>
      <span class="note">${esc(r.botX.name)} total <strong>${r.totalX}</strong> · ${esc(r.botY.name)} total <strong>${r.totalY}</strong> · difference <strong>${r.diff >= 0 ? '+' : ''}${r.diff}</strong></span></div>
    <table>
      <tr><th>Opponent (same seed)</th><th>${esc(r.botX.name)} score</th><th>Opponent</th><th>${esc(r.botY.name)} score</th><th>Opponent</th><th>Δ (Y − X)</th><th>Orders changed</th></tr>
      ${r.matches.map((m) => `<tr>
        <td><strong>${esc(m.opponent.name)}</strong><br><span class="muted mono" style="font-size:12px">seed ${esc(m.seed)} · #${m.hashX} → #${m.hashY}</span></td>
        <td>${m.scoreX}</td><td>${m.scoreOpponentVsX}</td><td>${m.scoreY}</td><td>${m.scoreOpponentVsY}</td>
        <td class="${m.scoreY - m.scoreX >= 0 ? 'pos' : 'neg'}">${m.scoreY - m.scoreX >= 0 ? '+' : ''}${m.scoreY - m.scoreX}</td>
        <td>${m.changedOrders.length} / 60</td></tr>`).join('')}
    </table>
    ${r.matches.map((m) => `
      <h3 style="margin:16px 0 8px">Changed orders vs ${esc(m.opponent.name)} (${m.changedOrders.length})</h3>
      ${m.changedOrders.length ? `<div class="scroll" style="max-height:240px"><table>
        <tr><th>Leg · order</th><th>Size</th><th>Ceiling</th><th>${esc(r.botX.name)} bid → outcome</th><th>${esc(r.botY.name)} bid → outcome</th><th>${esc(m.opponent.name)} bid</th></tr>
        ${m.changedOrders.map((c) => `<tr><td>Leg ${c.leg} · #${c.order.index}</td><td>${c.order.size}</td><td>${c.order.ceiling}</td>
          <td>${c.bidX ?? 'pass'} → ${c.outcomeX}</td><td>${c.bidY ?? 'pass'} → ${c.outcomeY}</td><td>${c.bidOpponentX ?? 'pass'}</td></tr>`).join('')}
      </table></div>` : '<p class="muted">No order changed outcome.</p>'}`).join('')}`;
  $('#v-run').onclick = () => {
    versions.xId = $('#v-x').value; versions.yId = $('#v-y').value;
    versions.seedBase = $('#v-seed').value.trim() || '31337';
    runVersions(); renderVersions();
  };
}
function runVersions() {
  const opponents = roster.filter((b) => b.id !== versions.xId && b.id !== versions.yId).slice(0, 3);
  versions.result = compareBotVersions(botById(versions.xId), botById(versions.yId), opponents, versions.seedBase);
}

// ---------- Developer ----------

function renderDeveloper(message = '') {
  $('#screen-developer').innerHTML = `
  <div class="two-col">
    <div class="card">
      <h2>⚙ The bot interface</h2>
      <p>A bot is a plain JavaScript object with a <span class="mono">bid(state)</span> function.
      It sees the order and its own capacity — never the other bot's bid — and returns an
      <strong>integer bid</strong> or <span class="mono">null</span> to pass. A bid is valid only above
      cost (3 × size), at or below the ceiling, with enough capacity left. Lowest valid bid wins;
      Seat 1 wins ties.</p>
      <pre>// my-bot.js — drop a bot like this into game/src/engine.js
export const myBot = {
  id: 'my-bot',
  name: 'MyBot',
  blurb: 'What my strategy does, in one line.',
  bid(state) {
    // state.order        { index, size, ceiling }
    // state.ordersLeft   orders after this one, this leg
    // state.capacityLeft my remaining capacity units
    // state.cost         3 * size
    // state.seat         1 or 2 (Seat 1 wins ties)
    // state.leg          1 or 2 (leg 2 swaps seats)
    // state.score        my score so far in the duel
    // state.rng          seeded random stream, private to me
    const margin = state.order.ceiling - state.cost;
    if (margin &lt; 3) return null;              // pass thin orders
    return state.cost + Math.ceil(margin / 3); // bid a third of the margin
  },
};</pre>
      <h3>How to add a bot</h3>
      <p>1. Write the object above in <span class="mono">game/src/engine.js</span> and add it to
      <span class="mono">builtinBots</span> — it appears in every screen, including the league.<br>
      2. Or prototype instantly with the parameter form on the right: your bot joins the roster
      for this session, no code needed.<br>
      3. Judge it on the <strong>Version comparison</strong> screen against the same opponents and
      seeds as the version it replaces, then inspect changed orders in Replay.</p>
      <h3>Add a bot by parameters</h3>
      <div class="controls" style="margin:0">
        <div class="field"><label>Name</label><input id="dev-name" value="MyBot" style="width:130px"></div>
        <div class="field"><label>Margin share %</label><input id="dev-share" type="number" value="30" min="1" max="100" style="width:90px"></div>
        <div class="field"><label>Min pts / unit</label><input id="dev-min" type="number" value="0.5" step="0.1" min="0" style="width:90px"></div>
        <button class="action" id="dev-add">+ Add bot</button>
      </div>
      <p class="muted">Roster now: ${roster.map((b) => esc(b.name)).join(' · ')}</p>
    </div>
    <div class="card">
      <h2>⇅ Duel-log JSON export / import</h2>
      <p>Export the current Arena duel (${esc(arena.log.bots[0].name)} vs ${esc(arena.log.bots[1].name)},
      seed <span class="mono">${esc(arena.log.seed)}</span>, hash <span class="mono">#${arena.log.hash}</span>)
      as JSON, or paste a log someone sent you. Import re-hashes the contents — an edited log is rejected —
      and opens it in Replay.</p>
      <div class="controls">
        <button class="action" id="dev-export">⬇ Export duel log JSON</button>
        <button class="ghost" id="dev-copy">Copy</button>
      </div>
      <textarea class="log" id="dev-json" placeholder="Exported duel-log JSON appears here — or paste a log and press Import."></textarea>
      <div class="controls" style="margin-top:10px">
        <button class="action" id="dev-import">⬆ Import &amp; open in Replay</button>
        <span id="dev-msg">${message}</span>
      </div>
      <h3>Log format</h3>
      <pre>{
  "format": "botarena-duel-log/v1",
  "seed": "31337",
  "bots": [{ "id": "taktik-v2", "name": "Taktik v2" }, …],
  "rules": { "orders": 30, "startCapacity": 24,
             "costPerUnit": 3, "seatPriority": 1 },
  "orders":  [ { "index": 1, "size": 3, "ceiling": 19 }, … ],
  "entries": [ /* 60 steps: bids, winner, earn,
                  capacityAfter, scoreAfter, why */ ],
  "finalScores": { "taktik-v2": 87, "sprint": 64 },
  "winnerId": "taktik-v2",
  "hash": "…"   // short hash of everything above
}</pre>
    </div>
  </div>`;
  $('#dev-export').onclick = () => {
    const text = exportDuelLogJson(arena.log);
    $('#dev-json').value = text;
    const a = document.createElement('a');
    a.href = URL.createObjectURL(new Blob([text], { type: 'application/json' }));
    a.download = `botarena-duel-${arena.log.seed}-${arena.log.hash}.json`;
    a.click();
    URL.revokeObjectURL(a.href);
    $('#dev-msg').innerHTML = '<span class="ok">Exported.</span>';
  };
  $('#dev-copy').onclick = async () => {
    $('#dev-json').value = exportDuelLogJson(arena.log);
    try { await navigator.clipboard.writeText($('#dev-json').value); $('#dev-msg').innerHTML = '<span class="ok">Copied.</span>'; }
    catch { $('#dev-json').select(); $('#dev-msg').textContent = 'Select and copy manually.'; }
  };
  $('#dev-import').onclick = () => {
    try {
      const log = importDuelLogJson($('#dev-json').value);
      loadReplay(log, 1);
      switchTab('replay');
    } catch (err) {
      $('#dev-msg').innerHTML = `<span class="err">${esc(err.message)}</span>`;
    }
  };
  $('#dev-add').onclick = () => {
    const name = $('#dev-name').value.trim() || 'MyBot';
    const bot = makeCustomBot({
      name,
      marginShare: Math.min(1, Math.max(0.01, Number($('#dev-share').value) / 100 || 0.3)),
      minMarginPerUnit: Math.max(0, Number($('#dev-min').value) || 0),
    });
    const existing = roster.findIndex((b) => b.id === bot.id);
    if (existing >= 0) roster[existing] = bot; else roster.push(bot);
    board.result = null; versions.result = null;
    renderDeveloper(`<span class="ok">${esc(name)} added — pick it in Arena, Leaderboard or Versions.</span>`);
  };
}

// ---------- tabs / boot ----------

function switchTab(name) {
  document.querySelectorAll('.tab').forEach((t) => t.classList.toggle('active', t.dataset.tab === name));
  document.querySelectorAll('.screen').forEach((s) => s.classList.toggle('active', s.id === `screen-${name}`));
  if (name !== 'arena') stopArena();
}
document.querySelectorAll('.tab').forEach((t) => { t.onclick = () => switchTab(t.dataset.tab); });

renderArena();
renderReplay();
renderLeaderboard();
renderVersions();
renderDeveloper();
const shot = params.get('shot');
if (shot && ['arena', 'replay', 'leaderboard', 'versions', 'developer'].includes(shot)) switchTab(shot);
