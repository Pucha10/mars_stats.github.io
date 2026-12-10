// Remik – lista gier, ranking i statystyki (remik_stats.html)
const FINISHED_PAGE = 12;

let games = []; // gry z dołączoną analizą: {..., rounds, a}
let knownPlayers = [];
let activeFilter = "";
let showAllFinished = false;
let picked = []; // gracze wybrani do nowej gry (w kolejności rozdawania)

// ---------- dane ----------
async function loadData() {
    const [gameRows, roundRows] = await Promise.all([
        sbFetchAll(`${GAME.gamesTable}?select=id,game_number,players,status,winner,created_at&order=game_number.desc`),
        sbFetchAll(`${GAME.roundsTable}?select=id,game_id,round_number,shuffler,cards&order=game_id.asc,round_number.asc`),
    ]);
    const byGame = new Map();
    roundRows.forEach((r) => {
        if (!byGame.has(r.game_id)) byGame.set(r.game_id, []);
        byGame.get(r.game_id).push(r);
    });
    games = gameRows
        .filter((g) => Array.isArray(g.players) && g.players.length)
        .map((g) => {
            const rounds = byGame.get(g.id) || [];
            return { ...g, rounds, a: analyzeGame(g, rounds) };
        });

    const list = (await getPlayersList()) || [];
    const names = new Set(list.map((p) => p.Name).filter(Boolean));
    games.forEach((g) => g.players.forEach((p) => names.add(p)));
    knownPlayers = [...names].sort((a, b) => a.localeCompare(b, "pl"));
}

async function refresh() {
    try {
        await loadData();
        renderAll();
    } catch (err) {
        console.error("Błąd wczytywania:", err);
        $("#games-box").innerHTML =
            '<div class="empty error">Nie udało się wczytać gier. Sprawdź połączenie i odśwież stronę.</div>';
    }
}

const finishedGames = () => games.filter((g) => g.status === "finished");
const isWinner = (g, p) => g.status === "finished" && g.winner === p;
const chrono = (list) => [...list].sort((a, b) => a.game_number - b.game_number);

// ---------- statystyki ----------
function playerStats(name) {
    const fin = chrono(finishedGames().filter((g) => g.players.includes(name)));
    const all = games.filter((g) => g.players.includes(name));
    const s = {
        name,
        games: fin.length,
        wins: fin.filter((g) => isWinner(g, name)).length,
        rounds: 0,
        roundWins: 0,
        lostCards: 0,
        lostRounds: 0,
        bestPot: 0,
        dealt: 0,
        dealtWins: 0,
        notDealt: 0,
        notDealtWins: 0,
        pts: [],
        streak: 0,
        bySize: {},
    };
    s.rate = s.games ? (s.wins / s.games) * 100 : 0;
    let cur = 0;
    for (const g of fin) {
        const total = g.a.totals[name];
        s.pts.push({ g, total, rank: g.a.standings.find((x) => x.name === name).rank });
        cur = isWinner(g, name) ? cur + 1 : 0;
        s.streak = Math.max(s.streak, cur);
        const size = g.players.length >= 4 ? "4+" : String(g.players.length);
        s.bySize[size] ??= { games: 0, wins: 0 };
        s.bySize[size].games++;
        if (isWinner(g, name)) s.bySize[size].wins++;
    }
    for (const g of all)
        for (const r of g.a.results) {
            if (!r.winner) continue;
            s.rounds++;
            const won = r.winner === name;
            if (won) {
                s.roundWins++;
                s.bestPot = Math.max(s.bestPot, r.pot);
            } else {
                s.lostRounds++;
                s.lostCards += Number(r.cards[name]) || 0;
            }
            if (r.shuffler === name) {
                s.dealt++;
                if (won) s.dealtWins++;
            } else {
                s.notDealt++;
                if (won) s.notDealtWins++;
            }
        }
    s.roundRate = s.rounds ? (s.roundWins / s.rounds) * 100 : 0;
    s.avgPts = s.pts.length ? s.pts.reduce((a, x) => a + x.total, 0) / s.pts.length : null;
    s.balance = s.pts.reduce((a, x) => a + x.total, 0);
    s.best = s.pts.length ? s.pts.reduce((a, x) => (x.total > a.total ? x : a)) : null;
    s.worst = s.pts.length ? s.pts.reduce((a, x) => (x.total < a.total ? x : a)) : null;
    s.avgLost = s.lostRounds ? s.lostCards / s.lostRounds : null;
    return s;
}

function allPlayerStats() {
    const names = [...new Set(games.flatMap((g) => g.players))];
    return names
        .map(playerStats)
        .filter((s) => s.games || s.rounds)
        .sort((a, b) => b.wins - a.wins || b.rate - a.rate || b.games - a.games);
}

// Kto był wyżej w zakończonych grach, w których grali razem
function headToHead(only = null) {
    const pairs = new Map();
    for (const g of finishedGames()) {
        const st = g.a.standings;
        for (let i = 0; i < st.length; i++)
            for (let j = i + 1; j < st.length; j++) {
                if (st[i].rank === st[j].rank) continue;
                const [a, b] = [st[i].name, st[j].name].sort((x, y) => x.localeCompare(y, "pl"));
                if (only && a !== only && b !== only) continue;
                const key = `${a}\u0000${b}`;
                const p = pairs.get(key) ?? { a, b, aw: 0, bw: 0 };
                // st jest posortowane – i jest wyżej niż j
                if (st[i].name === a) p.aw++;
                else p.bw++;
                pairs.set(key, p);
            }
    }
    return [...pairs.values()].sort((x, y) => y.aw + y.bw - (x.aw + x.bw));
}

function records() {
    const fin = finishedGames();
    const out = [];
    const scores = fin.flatMap((g) => g.a.standings.map((st) => ({ g, ...st })));
    if (scores.length) {
        const hi = scores.reduce((a, x) => (x.pts > a.pts ? x : a));
        const lo = scores.reduce((a, x) => (x.pts < a.pts ? x : a));
        out.push({ ico: "🚀", label: "Najwyższy wynik w grze", who: hi.name, where: `gra #${hi.g.game_number}`, val: signed(hi.pts) });
        out.push({ ico: "🕳️", label: "Najniższy wynik w grze", who: lo.name, where: `gra #${lo.g.game_number}`, val: signed(lo.pts) });
    }
    const rounds = games.flatMap((g) => g.a.results.map((r) => ({ g, ...r }))).filter((r) => r.winner);
    if (rounds.length) {
        const pot = rounds.reduce((a, x) => (x.pot > a.pot ? x : a));
        out.push({ ico: "💰", label: `Największa pula ${GAME.inRound}`, who: pot.winner, where: `gra #${pot.g.game_number}, ${GAME.round[0]} ${pot.round.round_number}`, val: `+${pot.pot}` });
    }
    if (fin.length) {
        const longest = fin.reduce((a, g) => (g.rounds.length > a.rounds.length ? g : a));
        out.push({ ico: "⏳", label: "Najdłuższa gra", who: `Gra #${longest.game_number}`, where: longest.players.join(", "), val: `${longest.rounds.length} ${GAME.roundShort}` });
        let most = null;
        fin.forEach((g) =>
            g.a.standings.forEach((st) => {
                if (!most || st.wins > most.wins) most = { g, ...st };
            }),
        );
        if (most) out.push({ ico: "🎯", label: `Najwięcej ${GAME.roundWon[2]} w grze`, who: most.name, where: `gra #${most.g.game_number}`, val: `${most.wins}×` });
        // comeback: zwycięzca, który w trakcie gry był najgłębiej pod kreską
        let comeback = null;
        fin.forEach((g) => {
            if (!g.winner || !(g.winner in g.a.minTotal)) return;
            const low = g.a.minTotal[g.winner];
            if (low < 0 && (!comeback || low < comeback.low)) comeback = { g, who: g.winner, low };
        });
        if (comeback)
            out.push({ ico: "🔥", label: "Największy powrót", who: comeback.who, where: `gra #${comeback.g.game_number} – wygrana mimo ${signed(comeback.low)} pkt po drodze`, val: signed(comeback.low) });
    }
    const streak = allPlayerStats().reduce((a, s) => (!a || s.streak > a.streak ? s : a), null);
    if (streak && streak.streak > 1)
        out.push({ ico: "⚡", label: "Najdłuższa seria wygranych gier", who: streak.name, where: "pod rząd", val: `${streak.streak}×` });
    return out;
}

// ---------- render: nagłówek ----------
function renderHero() {
    const rows = allPlayerStats();
    const fin = finishedGames().length;
    const live = games.length - fin;
    $("#hero-summary").innerHTML = games.length
        ? `<div class="hero-count"><b>${fin}</b> ${plural(fin, "gra zakończona", "gry zakończone", "gier zakończonych")}${live ? ` · <b>${live}</b> w toku` : ""}</div>
           <div class="leader-strip">
             ${rows
                 .slice(0, 5)
                 .map(
                     (p, i) => `
               <button type="button" class="leader ${i === 0 ? "is-top" : ""}" data-player="${esc(p.name)}">
                 <span class="leader-wins">${p.wins}</span>
                 <span class="leader-name">${esc(p.name)}</span>
                 <span class="leader-sub">${pct(p.rate)} wygr.</span>
               </button>`,
                 )
                 .join("")}
           </div>`
        : '<div class="hero-count">Jeszcze żadnej gry – zacznij pierwszą!</div>';
}

// ---------- render: gry ----------
function renderFilter() {
    const players = [...new Set(games.flatMap((g) => g.players))].sort((a, b) => a.localeCompare(b, "pl"));
    const box = $("#player-filter");
    if (players.length < 3) {
        box.hidden = true;
        activeFilter = "";
        return;
    }
    box.hidden = false;
    box.innerHTML = ["", ...players]
        .map(
            (p) =>
                `<button type="button" class="chip ${p === activeFilter ? "is-on" : ""}" data-filter="${esc(p)}" aria-pressed="${p === activeFilter}">${p ? esc(p) : "Wszyscy"}</button>`,
        )
        .join("");
}

function gameCard(g) {
    const live = g.status !== "finished";
    const draw = !live && (!g.winner || g.winner === "Remis");
    const n = g.rounds.length;
    const meta = [
        `<span>${g.players.length} ${plural(g.players.length, "gracz", "graczy", "graczy")}</span>`,
        `<span>${n} ${roundsWord(n)}</span>`,
        g.created_at ? `<span>${esc(dateLabel(g.created_at))}</span>` : "",
    ].join("");
    const pill = live
        ? '<span class="pill live">W toku</span>'
        : draw
          ? '<span class="pill draw">Remis</span>'
          : "";
    const rows = g.a.standings
        .map(
            (st) => `
        <li class="${!live && st.name === g.winner ? "is-winner" : ""}">
          <span class="rk">${live ? `${st.rank}.` : medal(st.rank)}</span>
          <span class="nm">${esc(st.name)}</span>
          <span class="rw">${st.wins} ${plural(st.wins, "wygr.", "wygr.", "wygr.")}</span>
          <span class="pt ${st.pts > 0 ? "pos" : st.pts < 0 ? "neg" : ""}">${signed(st.pts)}</span>
        </li>`,
        )
        .join("");
    const foot = live
        ? `<div class="gcard-foot"><span>${GAME.dealer}: <b>${esc(nextShuffler(g.players, g.rounds))}</b></span><span class="gcard-go">Graj dalej ›</span></div>`
        : "";
    return `
      <a class="gcard ${live ? "is-live" : ""}" href="${GAME.detailPage}?id=${g.id}">
        <div class="gcard-top"><span class="gcard-num">#${g.game_number}</span><span class="gcard-meta">${meta}</span>${pill}</div>
        <ol class="gcard-rows">${rows}</ol>
        ${foot}
      </a>`;
}

function renderGames() {
    const box = $("#games-box");
    const list = activeFilter ? games.filter((g) => g.players.includes(activeFilter)) : games;
    if (!list.length) {
        box.innerHTML = games.length
            ? '<div class="empty">Brak gier z tym graczem.</div>'
            : '<div class="empty">Brak gier. Kliknij „Nowa gra”, aby zacząć!</div>';
        return;
    }
    const live = list.filter((g) => g.status !== "finished");
    const fin = list.filter((g) => g.status === "finished");
    const shown = showAllFinished ? fin : fin.slice(0, FINISHED_PAGE);
    box.innerHTML = `
      ${
          live.length
              ? `<h2 class="section-title"><span class="live-dot" aria-hidden="true"></span>W toku <span class="count">${live.length}</span></h2>
                 <div class="rgames">${live.map(gameCard).join("")}</div>`
              : ""
      }
      ${
          fin.length
              ? `<h2 class="section-title">Zakończone <span class="count">${fin.length}</span></h2>
                 <div class="rgames">${shown.map(gameCard).join("")}</div>
                 ${fin.length > shown.length ? `<button type="button" id="show-more" class="btn btn-ghost btn-block more-btn">Pokaż wszystkie (${fin.length})</button>` : ""}`
              : ""
      }`;
}

// ---------- render: statystyki ----------
function rankTable(rows) {
    return `
    <div class="tbl tbl-rank" role="table">
      <div class="tr th" role="row"><span>Gracz</span><span>Gry</span><span>Wygr.</span><span>Win %</span><span>${GAME.roundPct}</span><span class="hide-xs">Śr. pkt</span></div>
      ${rows
          .map(
              (s) => `
        <div class="tr is-link" role="row" data-player="${esc(s.name)}" tabindex="0">
          <span class="name">${esc(s.name)}</span>
          <span>${s.games}</span>
          <span>${s.wins}</span>
          <span><b class="${wrClass(s.rate, 40)}">${pct(s.rate)}</b></span>
          <span>${pct(s.roundRate)}</span>
          <span class="hide-xs ${s.avgPts > 0 ? "pos" : s.avgPts < 0 ? "neg" : ""}">${s.avgPts == null ? "–" : signed(Math.round(s.avgPts))}</span>
        </div>`,
          )
          .join("")}
    </div>`;
}

function h2hHtml(list, limit = 8) {
    return `<div class="h2h-list">${list
        .slice(0, limit)
        .map((p) => {
            const n = p.aw + p.bw;
            return `
      <div class="h2h">
        <div class="h2h-names"><span class="${p.aw >= p.bw ? "lead" : ""}">${esc(p.a)}</span><span class="h2h-score"><b>${p.aw}</b> : <b>${p.bw}</b></span><span class="${p.bw >= p.aw ? "lead" : ""}">${esc(p.b)}</span></div>
        <div class="h2h-bar" role="img" aria-label="${esc(p.a)} ${p.aw}, ${esc(p.b)} ${p.bw}"><span style="width:${(p.aw / n) * 100}%"></span></div>
      </div>`;
        })
        .join("")}</div>`;
}

function recordsHtml(list) {
    return `<div class="records">${list
        .map(
            (r) => `
      <div class="record">
        <span class="record-ico" aria-hidden="true">${r.ico}</span>
        <span class="record-txt"><small>${esc(r.label)}</small><span>${esc(r.who)}</span><em>${esc(r.where)}</em></span>
        <span class="record-val">${esc(r.val)}</span>
      </div>`,
        )
        .join("")}</div>`;
}

function renderStats() {
    const box = $("#view-stats");
    const fin = finishedGames();
    if (!games.length) {
        box.innerHTML = '<div class="empty">Statystyki pojawią się po pierwszej grze.</div>';
        return;
    }
    const players = allPlayerStats();
    const allRounds = games.flatMap((g) => g.a.results.map((r) => ({ g, ...r }))).filter((r) => r.winner);
    const avgRounds = fin.length ? fin.reduce((a, g) => a + g.rounds.length, 0) / fin.length : null;
    const avgPot = allRounds.length ? allRounds.reduce((a, r) => a + r.pot, 0) / allRounds.length : null;

    // efekt rozdającego
    const dealerWins = allRounds.filter((r) => r.shuffler === r.winner).length;
    const expected = allRounds.length ? allRounds.reduce((a, r) => a + 1 / r.g.players.length, 0) / allRounds.length : 0;
    const dealerRate = allRounds.length ? (dealerWins / allRounds.length) * 100 : 0;
    const dealerNote =
        Math.abs(dealerRate - expected * 100) < 3
            ? "czyli mniej więcej tyle, ile wynika z losu"
            : dealerRate > expected * 100
              ? GAME.dealHelps
              : GAME.dealHurts;

    // aktywność – ostatnie 12 miesięcy z grami
    const months = new Map();
    games.forEach((g) => {
        if (!g.created_at) return;
        const d = new Date(g.created_at);
        const key = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}`;
        months.set(key, (months.get(key) || 0) + 1);
    });
    const monthRows = [...months.entries()].sort((a, b) => a[0].localeCompare(b[0])).slice(-12);
    const maxMonth = Math.max(1, ...monthRows.map((m) => m[1]));
    const monthName = (key) => {
        const [y, m] = key.split("-").map(Number);
        return new Date(y, m - 1, 1).toLocaleDateString("pl-PL", { month: "short", year: "2-digit" });
    };

    const h2h = headToHead();
    box.innerHTML = `
    <div class="kpi-row">
      <div class="kpi"><b>${fin.length}</b><span>zakończonych gier</span></div>
      <div class="kpi"><b>${allRounds.length}</b><span>${GAME.round[2]}</span></div>
      <div class="kpi"><b>${fmt(avgRounds)}</b><span>śr. ${GAME.round[2]} na grę</span></div>
      <div class="kpi"><b>${fmt(avgPot)}</b><span>śr. pula (${GAME.round[0]})</span></div>
    </div>

    <section class="card">
      <h3>🏆 Ranking</h3>
      ${rankTable(players)}
      <p class="note">Win % = wygrane gry / zakończone gry. ${GAME.roundPct} = ${GAME.roundWon[1]} (${GAME.outWhat}). Dotknij gracza, żeby zobaczyć szczegóły.</p>
    </section>

    ${
        allRounds.length
            ? `<section class="card">
      <h3>${GAME.icon} ${GAME.dealerEffect}</h3>
      <p class="insight">${GAME.dealerNoun} wygrał <b>${pct(dealerRate)}</b> ${GAME.round[2]} (${dealerWins} z ${allRounds.length}). Przy losowym podziale byłoby to ok. <b>${pct(expected * 100)}</b> ${dealerNote}</p>
    </section>`
            : ""
    }

    <section class="card">
      <h3>🏅 Rekordy</h3>
      ${recordsHtml(records())}
    </section>

    ${h2h.length ? `<section class="card"><h3>⚔️ Pojedynki</h3>${h2hHtml(h2h)}<p class="note">Kto skończył wyżej w zakończonych grach, w których grali razem.</p></section>` : ""}

    ${
        monthRows.length > 1
            ? `<section class="card"><h3>📅 Aktywność</h3><div class="bars">${monthRows
                  .map(
                      ([k, v]) => `
        <div class="bar"><span class="bar-label">${esc(monthName(k))}</span><span class="bar-track"><span style="width:${(v / maxMonth) * 100}%"></span></span><span class="bar-val">${v} ${plural(v, "gra", "gry", "gier")}</span></div>`,
                  )
                  .join("")}</div></section>`
            : ""
    }`;
}

// ---------- karta gracza ----------
function openPlayer(name) {
    const s = playerStats(name);
    const others = headToHead(name).map((p) =>
        p.a === name ? { opp: p.b, w: p.aw, l: p.bw } : { opp: p.a, w: p.bw, l: p.aw },
    );
    const form = s.pts.slice(-10);
    const recent = s.pts.slice(-6).reverse();
    const sizes = ["2", "3", "4+"].filter((k) => s.bySize[k]);
    const dealRate = s.dealt ? (s.dealtWins / s.dealt) * 100 : null;
    const noDealRate = s.notDealt ? (s.notDealtWins / s.notDealt) * 100 : null;

    $("#player-title").textContent = name;
    $("#player-body").innerHTML = `
      <div class="kpi-row kpi-5">
        <div class="kpi"><b>${s.games}</b><span>gry</span></div>
        <div class="kpi"><b>${s.wins}</b><span>wygrane</span></div>
        <div class="kpi"><b class="${wrClass(s.rate, 40)}">${pct(s.rate)}</b><span>winratio</span></div>
        <div class="kpi"><b>${pct(s.roundRate)}</b><span>${GAME.roundRateLabel}</span></div>
        <div class="kpi"><b class="${s.avgPts > 0 ? "pos" : s.avgPts < 0 ? "neg" : ""}">${s.avgPts == null ? "–" : signed(Math.round(s.avgPts))}</b><span>śr. pkt / grę</span></div>
      </div>

      ${
          form.length
              ? `<div class="form-strip" aria-label="Ostatnie gry: W wygrana, P przegrana, R remis">
          <span class="muted small">Forma</span>
          ${form
              .map((x) => {
                  const res = isWinner(x.g, name) ? "w" : x.g.winner === "Remis" ? "r" : "l";
                  return `<span class="dot ${res === "w" ? "w" : "l"}" title="#${x.g.game_number}">${res === "w" ? "W" : res === "r" ? "R" : "P"}</span>`;
              })
              .join("")}
        </div>`
              : ""
      }

      ${
          s.best
              ? `<div class="highlights">
          <div><small>Najlepsza gra</small><b class="pos">${signed(s.best.total)} pkt</b><span>gra #${s.best.g.game_number} · ${medal(s.best.rank)} miejsce</span></div>
          <div><small>Najgorsza gra</small><b class="neg">${signed(s.worst.total)} pkt</b><span>gra #${s.worst.g.game_number} · ${s.worst.rank}. miejsce</span></div>
        </div>`
              : ""
      }

      <h4 class="sub">${GAME.inRounds}</h4>
      <div class="tbl">
        <div class="tr" style="grid-template-columns:1fr auto"><span class="name">Rozegrane / wygrane</span><span><b>${s.rounds}</b> / <b class="pos">${s.roundWins}</b></span></div>
        <div class="tr" style="grid-template-columns:1fr auto"><span class="name">Śr. ${GAME.unitGen} przy przegranej (${GAME.round[0]})</span><span><b>${fmt(s.avgLost)}</b></span></div>
        <div class="tr" style="grid-template-columns:1fr auto"><span class="name">Największa zgarnięta pula</span><span><b class="pos">${s.bestPot ? `+${s.bestPot}` : "–"}</b></span></div>
        <div class="tr" style="grid-template-columns:1fr auto"><span class="name">${GAME.dealing}</span><span><b>${dealRate == null ? "–" : pct(dealRate)}</b> / <b>${noDealRate == null ? "–" : pct(noDealRate)}</b></span></div>
        <div class="tr" style="grid-template-columns:1fr auto"><span class="name">Najdłuższa seria wygranych gier</span><span><b>${s.streak}</b></span></div>
        <div class="tr" style="grid-template-columns:1fr auto"><span class="name">Bilans wszystkich gier</span><span><b class="${s.balance > 0 ? "pos" : s.balance < 0 ? "neg" : ""}">${signed(s.balance)}</b></span></div>
      </div>

      ${
          sizes.length
              ? `<h4 class="sub">Wg liczby graczy</h4>
        <div class="tbl">
          <div class="tr th" style="grid-template-columns:1fr 50px 56px 64px"><span>Stół</span><span>Gry</span><span>Wygr.</span><span>Win %</span></div>
          ${sizes
              .map((k) => {
                  const b = s.bySize[k];
                  const r = (b.wins / b.games) * 100;
                  return `<div class="tr" style="grid-template-columns:1fr 50px 56px 64px"><span class="name">${k} graczy</span><span>${b.games}</span><span>${b.wins}</span><span><b class="${wrClass(r, 40)}">${pct(r)}</b></span></div>`;
              })
              .join("")}
        </div>`
              : ""
      }

      ${
          others.length
              ? `<h4 class="sub">Pojedynki</h4>
        <div class="tbl">
          ${others
              .map(
                  (o) =>
                      `<div class="tr" style="grid-template-columns:1fr auto"><span class="name">vs ${esc(o.opp)}</span><span><b class="${o.w > o.l ? "pos" : o.w < o.l ? "neg" : ""}">${o.w} : ${o.l}</b></span></div>`,
              )
              .join("")}
        </div>`
              : ""
      }

      ${
          recent.length
              ? `<h4 class="sub">Ostatnie gry</h4>
        <div class="recent">
          ${recent
              .map(
                  (x) => `
            <a href="${GAME.detailPage}?id=${x.g.id}" class="${isWinner(x.g, name) ? "is-win" : ""}" style="color:inherit;text-decoration:none;display:flex;justify-content:space-between;gap:10px;padding:9px 12px;border-radius:10px;background:var(--surface);font-size:14px">
              <span>#${x.g.game_number} · ${medal(x.rank)} z ${x.g.players.length}</span>
              <b class="${x.total > 0 ? "pos" : x.total < 0 ? "neg" : ""}">${signed(x.total)}</b>
            </a>`,
              )
              .join("")}
        </div>`
              : ""
      }`;
    openSheet("#player-sheet");
}

// ---------- nowa gra ----------
function renderPicker() {
    $("#pick-list").innerHTML =
        knownPlayers
            .map(
                (p) =>
                    `<button type="button" class="chip ${picked.includes(p) ? "is-on" : ""}" data-pick="${esc(p)}" aria-pressed="${picked.includes(p)}">${esc(p)}</button>`,
            )
            .join("") + `<button type="button" class="chip" data-new-player>＋ Nowy gracz</button>`;
    $("#order-box").hidden = picked.length === 0;
    $("#order-list").innerHTML = picked
        .map(
            (p, i) => `
      <li class="order-item">
        <b>${esc(p)}</b>
        ${i > 0 ? `<button type="button" class="icon-btn" data-up="${i}" aria-label="Przesuń ${esc(p)} w górę">↑</button>` : ""}
        <button type="button" class="icon-btn" data-unpick="${esc(p)}" aria-label="Usuń ${esc(p)}">✕</button>
      </li>`,
        )
        .join("");
}

function openNewGame() {
    // domyślnie skład z ostatniej gry
    picked = games[0] ? [...games[0].players] : [];
    $("#new-password").value = "";
    $("#new-error").hidden = true;
    renderPicker();
    openSheet("#new-sheet");
}

async function createPlayer(name) {
    const res = await fetch(`${SUPABASE_URL}/rest/v1/Players`, {
        method: "POST",
        headers: sbHeaders({ Prefer: "return=minimal" }),
        body: JSON.stringify({ Name: name }),
    });
    if (!res.ok && res.status !== 409) throw new Error((await res.text()) || res.statusText);
    if (!knownPlayers.includes(name)) knownPlayers = [...knownPlayers, name].sort((a, b) => a.localeCompare(b, "pl"));
}

async function startGame(ev) {
    ev.preventDefault();
    const err = $("#new-error");
    const show = (m) => {
        err.textContent = m;
        err.hidden = false;
    };
    if (picked.length < 2) return show("Wybierz przynajmniej 2 graczy.");
    if (picked.length > GAME.maxPlayers) return show(`Maksymalnie ${GAME.maxPlayers} graczy.`);
    const password = $("#new-password").value;
    if (!password) return show("Podaj hasło gry.");
    const btn = $("#new-save");
    btn.disabled = true;
    btn.textContent = "Tworzenie…";
    const next = Math.max(0, ...games.map((g) => g.game_number || 0)) + 1;
    // zapisuje grę i przechodzi do jej ekranu
    try {
        await createRoundGame({
            game_number: next,
            players: picked,
            status: "ongoing",
            winner: null,
            created_at: new Date().toISOString(),
            passwordHash: password,
        });
    } catch (e) {
        console.error(e);
        show("Nie udało się utworzyć gry.");
    }
    btn.disabled = false;
    btn.textContent = "Rozpocznij grę";
}

// ---------- widoki i zdarzenia ----------
function showTab(tab) {
    $$(".tab").forEach((b) => {
        const on = b.dataset.tab === tab;
        b.classList.toggle("is-active", on);
        b.setAttribute("aria-selected", on);
    });
    $("#view-games").hidden = tab !== "games";
    $("#view-stats").hidden = tab !== "stats";
    if (tab === "stats") renderStats();
    history.replaceState(null, "", tab === "stats" ? "#statystyki" : location.pathname);
}

function renderAll() {
    renderHero();
    renderFilter();
    renderGames();
    if (!$("#view-stats").hidden) renderStats();
}

document.addEventListener("click", async (ev) => {
    const t = ev.target;
    const tab = t.closest(".tab");
    if (tab) return showTab(tab.dataset.tab);
    const filter = t.closest("[data-filter]");
    if (filter) {
        activeFilter = filter.dataset.filter;
        renderFilter();
        return renderGames();
    }
    if (t.closest("#show-more")) {
        showAllFinished = true;
        return renderGames();
    }
    const player = t.closest("[data-player]");
    if (player) return openPlayer(player.dataset.player);
    if (t.closest("#fab")) return openNewGame();

    const pick = t.closest("[data-pick]");
    if (pick) {
        const p = pick.dataset.pick;
        picked = picked.includes(p) ? picked.filter((x) => x !== p) : [...picked, p];
        return renderPicker();
    }
    const unpick = t.closest("[data-unpick]");
    if (unpick) {
        picked = picked.filter((x) => x !== unpick.dataset.unpick);
        return renderPicker();
    }
    const up = t.closest("[data-up]");
    if (up) {
        const i = Number(up.dataset.up);
        [picked[i - 1], picked[i]] = [picked[i], picked[i - 1]];
        return renderPicker();
    }
    if (t.closest("[data-new-player]")) {
        const name = (prompt("Imię nowego gracza:") || "").trim();
        if (!name) return;
        try {
            await createPlayer(name);
            if (!picked.includes(name)) picked.push(name);
            renderPicker();
        } catch (err) {
            console.error(err);
            alert("Nie udało się dodać gracza.");
        }
    }
});
document.addEventListener("keydown", (ev) => {
    const row = ev.target.closest?.(".tr[data-player]");
    if (row && (ev.key === "Enter" || ev.key === " ")) {
        ev.preventDefault();
        openPlayer(row.dataset.player);
    }
});
$("#new-form").addEventListener("submit", startGame);

// stary link statystyki_gracza.html?name=X → remik_stats.html?gracz=X
const params = new URLSearchParams(location.search);
if (location.hash === "#statystyki") showTab("stats");
refresh().then(() => {
    const p = params.get("gracz");
    if (p && games.some((g) => g.players.includes(p))) openPlayer(p);
});
// odśwież po powrocie z ekranu gry
window.addEventListener("pageshow", (e) => e.persisted && refresh());
