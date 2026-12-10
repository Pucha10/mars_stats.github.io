// Tysiąc – lista gier, ranking i statystyki (tysiac.html)
const FINISHED_PAGE = 12;

let games = []; // {..., rounds, a}
let knownPlayers = [];
let activeFilter = "";
let showAllFinished = false;
let picked = [];
let liveGames = new Set(); // gry z trwającym rozdaniem na żywo

async function loadData() {
    const [gameRows, roundRows, liveRows] = await Promise.all([
        sbFetchAll("tysiac_games?select=id,game_number,players,status,winner,created_at&order=game_number.desc"),
        sbFetchAll("tysiac_rounds?select=id,game_id,round_number,shuffler,bid_winner,bid_amount,scores&order=game_id.asc,round_number.asc"),
        sbFetchAll("tysiac_active_state?select=game_id").catch(() => []),
    ]);
    liveGames = new Set(liveRows.map((r) => r.game_id));
    const byGame = new Map();
    roundRows.forEach((r) => {
        if (!byGame.has(r.game_id)) byGame.set(r.game_id, []);
        byGame.get(r.game_id).push(r);
    });
    games = gameRows
        .filter((g) => Array.isArray(g.players) && g.players.length)
        .map((g) => {
            const rounds = byGame.get(g.id) || [];
            return { ...g, rounds, a: analyzeTysiac(g, rounds) };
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
        bids: 0,
        bidsOk: 0,
        bidSum: 0,
        bestBid: 0,
        worstFail: 0,
        bombs: 0,
        defPts: 0,
        defRounds: 0,
        pts: [],
        streak: 0,
        bySize: {},
        bidCounts: {},
    };
    s.rate = s.games ? (s.wins / s.games) * 100 : 0;
    let cur = 0;
    for (const g of fin) {
        const st = g.a.standings.find((x) => x.name === name);
        s.pts.push({ g, total: g.a.totals[name], rank: st.rank, rounds: g.rounds.length });
        cur = isWinner(g, name) ? cur + 1 : 0;
        s.streak = Math.max(s.streak, cur);
        const size = String(Math.min(g.players.length, 4));
        s.bySize[size] ??= { games: 0, wins: 0 };
        s.bySize[size].games++;
        if (isWinner(g, name)) s.bySize[size].wins++;
    }
    for (const g of all)
        for (const r of g.a.results) {
            s.rounds++;
            if (r.bomb === name) s.bombs++;
            if (r.bidder === name) {
                s.bids++;
                s.bidSum += r.amount;
                s.bidCounts[r.amount] = (s.bidCounts[r.amount] || 0) + 1;
                if (r.ok) {
                    s.bidsOk++;
                    s.bestBid = Math.max(s.bestBid, r.amount);
                } else s.worstFail = Math.max(s.worstFail, r.amount);
            } else if (!r.bomb && r.bidder) {
                s.defRounds++;
                s.defPts += tNum(r.scores[name]);
            }
        }
    s.bidRate = s.bids ? (s.bidsOk / s.bids) * 100 : null;
    s.avgBid = s.bids ? s.bidSum / s.bids : null;
    s.avgDef = s.defRounds ? s.defPts / s.defRounds : null;
    s.avgPts = s.pts.length ? s.pts.reduce((a, x) => a + x.total, 0) / s.pts.length : null;
    s.best = s.pts.length ? s.pts.reduce((a, x) => (x.total > a.total ? x : a)) : null;
    const fav = Object.entries(s.bidCounts).sort((a, b) => b[1] - a[1] || a[0] - b[0])[0];
    s.favBid = fav ? { amount: Number(fav[0]), count: fav[1] } : null;
    return s;
}

function allPlayerStats() {
    const names = [...new Set(games.flatMap((g) => g.players))];
    return names
        .map(playerStats)
        .filter((s) => s.games || s.rounds)
        .sort((a, b) => b.wins - a.wins || b.rate - a.rate || b.games - a.games);
}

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
                if (st[i].name === a) p.aw++;
                else p.bw++;
                pairs.set(key, p);
            }
    }
    return [...pairs.values()].sort((x, y) => y.aw + y.bw - (x.aw + x.bw));
}

function allBids() {
    return games.flatMap((g) => g.a.results.filter((r) => r.bidder).map((r) => ({ g, ...r })));
}

function records() {
    const out = [];
    const bids = allBids();
    const okBids = bids.filter((b) => b.ok);
    const failBids = bids.filter((b) => !b.ok);
    if (okBids.length) {
        const b = okBids.reduce((a, x) => (x.amount > a.amount ? x : a));
        out.push({ ico: "👑", label: "Najwyższy ugrany kontrakt", who: b.bidder, where: `gra #${b.g.game_number}, rozdanie ${b.round.round_number}`, val: `${b.amount}` });
    }
    if (failBids.length) {
        const b = failBids.reduce((a, x) => (x.amount > a.amount ? x : a));
        out.push({ ico: "💥", label: "Najboleśniejsza wpadka", who: b.bidder, where: `gra #${b.g.game_number}, rozdanie ${b.round.round_number}`, val: signed(-b.amount) });
    }
    const fin = finishedGames().filter((g) => g.winner && g.winner !== "Remis" && g.rounds.length);
    const toGoal = fin.filter((g) => g.a.totals[g.winner] >= GOAL);
    if (toGoal.length) {
        const g = toGoal.reduce((a, x) => (x.rounds.length < a.rounds.length ? x : a));
        out.push({ ico: "⚡", label: `Najszybsze ${GOAL}`, who: g.winner, where: `gra #${g.game_number}`, val: `${g.rounds.length} rozd.` });
    }
    if (fin.length) {
        const g = fin.reduce((a, x) => (x.rounds.length > a.rounds.length ? x : a));
        out.push({ ico: "⏳", label: "Najdłuższa gra", who: `Gra #${g.game_number}`, where: g.players.join(", "), val: `${g.rounds.length} rozd.` });
        let comeback = null;
        fin.forEach((x) => {
            const low = x.a.minTotal[x.winner];
            if (low < 0 && (!comeback || low < comeback.low)) comeback = { g: x, low };
        });
        if (comeback)
            out.push({ ico: "🔥", label: "Największy powrót", who: comeback.g.winner, where: `gra #${comeback.g.game_number} – wygrana mimo ${signed(comeback.low)} pkt po drodze`, val: signed(comeback.low) });
    }
    const ps = allPlayerStats();
    const bomber = ps.reduce((a, s) => (!a || s.bombs > a.bombs ? s : a), null);
    if (bomber && bomber.bombs) out.push({ ico: "💣", label: "Król bomb", who: bomber.name, where: "najwięcej rzuconych bomb", val: `${bomber.bombs}×` });
    const streak = ps.reduce((a, s) => (!a || s.streak > a.streak ? s : a), null);
    if (streak && streak.streak > 1) out.push({ ico: "🏆", label: "Najdłuższa seria wygranych gier", who: streak.name, where: "pod rząd", val: `${streak.streak}×` });
    return out;
}

// ---------- render: nagłówek i gry ----------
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
        `<span>${n} ${plural(n, "rozdanie", "rozdania", "rozdań")}</span>`,
        g.created_at ? `<span>${esc(dateLabel(g.created_at))}</span>` : "",
    ].join("");
    const pill = live
        ? liveGames.has(g.id)
            ? '<span class="pill bomb">● Na żywo</span>'
            : '<span class="pill live">W toku</span>'
        : draw
          ? '<span class="pill draw">Remis</span>'
          : "";
    const rows = g.a.standings
        .map(
            (st) => `
        <li class="${!live && st.name === g.winner ? "is-winner" : ""}">
          <span class="rk">${live ? `${st.rank}.` : medal(st.rank)}</span>
          <span class="nm">${esc(st.name)}</span>
          <span class="rw">${live ? `do ${GOAL}: ${Math.max(0, GOAL - st.pts)}` : `${st.made} ugr.`}</span>
          <span class="pt ${st.pts > 0 ? "pos" : st.pts < 0 ? "neg" : ""}">${st.pts}</span>
        </li>`,
        )
        .join("");
    const foot = live
        ? `<div class="gcard-foot"><span>Rozdaje: <b>${esc(tShuffler(g.players, g.rounds))}</b> · musik: <b>${esc(tMusik(g.players, g.rounds))}</b></span><span class="gcard-go">Graj ›</span></div>`
        : "";
    return `
      <a class="gcard ${live ? "is-live" : ""}" href="tysiac_detale.html?id=${g.id}">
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
      ${live.length ? `<h2 class="section-title"><span class="live-dot" aria-hidden="true"></span>W toku <span class="count">${live.length}</span></h2><div class="rgames">${live.map(gameCard).join("")}</div>` : ""}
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
      <div class="tr th" role="row"><span>Gracz</span><span>Gry</span><span>Wygr.</span><span>Win %</span><span>Licyt. %</span><span class="hide-xs">Śr. kontr.</span></div>
      ${rows
          .map(
              (s) => `
        <div class="tr is-link" role="row" data-player="${esc(s.name)}" tabindex="0">
          <span class="name">${esc(s.name)}</span>
          <span>${s.games}</span>
          <span>${s.wins}</span>
          <span><b class="${wrClass(s.rate, 40)}">${pct(s.rate)}</b></span>
          <span>${s.bidRate == null ? "–" : pct(s.bidRate)}</span>
          <span class="hide-xs">${fmt(s.avgBid, 0)}</span>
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
    const bids = allBids();
    const okRate = bids.length ? (bids.filter((b) => b.ok).length / bids.length) * 100 : null;
    const avgBid = bids.length ? bids.reduce((a, b) => a + b.amount, 0) / bids.length : null;
    const roundsCount = games.reduce((a, g) => a + g.rounds.length, 0);
    const avgRounds = fin.length ? fin.reduce((a, g) => a + g.rounds.length, 0) / fin.length : null;
    const bombsCount = games.reduce((a, g) => a + g.a.results.filter((r) => r.bomb).length, 0);

    // skuteczność wg wysokości kontraktu
    const bands = [
        { label: "100", test: (x) => x <= 100 },
        { label: "110–120", test: (x) => x > 100 && x <= 120 },
        { label: "130–150", test: (x) => x > 120 && x <= 150 },
        { label: "160–190", test: (x) => x > 150 && x < 200 },
        { label: "200+", test: (x) => x >= 200 },
    ]
        .map((b) => {
            const list = bids.filter((x) => b.test(x.amount));
            return { ...b, n: list.length, ok: list.filter((x) => x.ok).length };
        })
        .filter((b) => b.n);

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
      <div class="kpi"><b>${roundsCount}</b><span>rozdań · ${fmt(avgRounds)} na grę</span></div>
      <div class="kpi"><b>${okRate == null ? "–" : pct(okRate)}</b><span>ugranych kontraktów</span></div>
      <div class="kpi"><b>${fmt(avgBid, 0)}</b><span>śr. kontrakt · ${bombsCount} 💣</span></div>
    </div>

    <section class="card">
      <h3>🏆 Ranking</h3>
      ${rankTable(players)}
      <p class="note">Win % = wygrane gry / zakończone gry. Licyt. % = ile wylicytowanych kontraktów udało się ugrać. Dotknij gracza, żeby zobaczyć szczegóły.</p>
    </section>

    ${
        bands.length
            ? `<section class="card">
      <h3>📢 Licytacje</h3>
      <div class="bands">
        ${bands
            .map((b) => {
                const r = (b.ok / b.n) * 100;
                return `<div class="band-row"><span class="bar-label">${b.label}</span><span class="bar-track"><span style="width:${r}%"></span></span><span class="bar-val"><b class="${wrClass(r, 60)}">${pct(r)}</b> · ${b.ok}/${b.n}</span></div>`;
            })
            .join("")}
      </div>
      <p class="note">Jak często udaje się ugrać kontrakt danej wysokości.</p>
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
    const sizes = ["2", "3", "4"].filter((k) => s.bySize[k]);
    const line = (label, val) =>
        `<div class="tr" style="grid-template-columns:1fr auto"><span class="name">${label}</span><span>${val}</span></div>`;

    $("#player-title").textContent = name;
    $("#player-body").innerHTML = `
      <div class="kpi-row kpi-5">
        <div class="kpi"><b>${s.games}</b><span>gry</span></div>
        <div class="kpi"><b>${s.wins}</b><span>wygrane</span></div>
        <div class="kpi"><b class="${wrClass(s.rate, 40)}">${pct(s.rate)}</b><span>winratio</span></div>
        <div class="kpi"><b>${s.bidRate == null ? "–" : pct(s.bidRate)}</b><span>ugrane kontrakty</span></div>
        <div class="kpi"><b>${s.avgPts == null ? "–" : Math.round(s.avgPts)}</b><span>śr. pkt na koniec gry</span></div>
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

      <div class="highlights">
        <div><small>Ulubiony kontrakt</small><b>${s.favBid ? s.favBid.amount : "–"}</b><span>${s.favBid ? `${s.favBid.count}× wylicytowany` : "brak licytacji"}</span></div>
        <div><small>Najwyżej ugrane</small><b class="pos">${s.bestBid || "–"}</b><span>${s.worstFail ? `największa wpadka: ${signed(-s.worstFail)}` : "bez wpadek"}</span></div>
      </div>

      <h4 class="sub">Licytacje i rozdania</h4>
      <div class="tbl">
        ${line("Wylicytowane / ugrane / spalone", `<b>${s.bids}</b> / <b class="pos">${s.bidsOk}</b> / <b class="neg">${s.bids - s.bidsOk}</b>`)}
        ${line("Średni kontrakt", `<b>${fmt(s.avgBid, 0)}</b>`)}
        ${line("Śr. punkty w obronie (cudza licytacja)", `<b>${fmt(s.avgDef)}</b>`)}
        ${line("Rzucone bomby 💣", `<b>${s.bombs}</b>`)}
        ${line("Rozegrane rozdania", `<b>${s.rounds}</b>`)}
        ${line("Najdłuższa seria wygranych gier", `<b>${s.streak}</b>`)}
        ${s.best ? line("Najlepszy wynik końcowy", `<b class="pos">${s.best.total}</b> <small class="muted">(#${s.best.g.game_number})</small>`) : ""}
      </div>

      ${
          sizes.length > 1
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
        <div class="tbl">${others
            .map((o) => line(`vs ${esc(o.opp)}`, `<b class="${o.w > o.l ? "pos" : o.w < o.l ? "neg" : ""}">${o.w} : ${o.l}</b>`))
            .join("")}</div>`
              : ""
      }

      ${
          recent.length
              ? `<h4 class="sub">Ostatnie gry</h4>
        <div class="recent">
          ${recent
              .map(
                  (x) => `
            <a href="tysiac_detale.html?id=${x.g.id}" class="${isWinner(x.g, name) ? "is-win" : ""}" style="color:inherit;text-decoration:none;display:flex;justify-content:space-between;gap:10px;padding:9px 12px;border-radius:10px;background:var(--surface);font-size:14px">
              <span>#${x.g.game_number} · ${medal(x.rank)} z ${x.g.players.length} · ${x.rounds} rozd.</span>
              <b class="${x.total > 0 ? "pos" : x.total < 0 ? "neg" : ""}">${x.total}</b>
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
    if (picked.length > 4) return show("W Tysiąca gra się maksymalnie w 4 osoby.");
    const btn = $("#new-save");
    btn.disabled = true;
    btn.textContent = "Tworzenie…";
    try {
        const res = await fetch(`${SUPABASE_URL}/rest/v1/tysiac_games`, {
            method: "POST",
            headers: sbHeaders({ Prefer: "return=representation" }),
            body: JSON.stringify({
                game_number: Math.max(0, ...games.map((g) => g.game_number || 0)) + 1,
                players: picked,
                status: "ongoing",
                winner: null,
                password_plain: $("#new-password").value.trim() || null,
                created_at: new Date().toISOString(),
            }),
        });
        if (!res.ok) throw new Error((await res.text()) || res.statusText);
        const data = await res.json();
        location.href = `tysiac_detale.html?id=${data[0].id}`;
    } catch (e) {
        console.error(e);
        show("Nie udało się utworzyć gry.");
        btn.disabled = false;
        btn.textContent = "Rozpocznij grę";
    }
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

const params = new URLSearchParams(location.search);
if (location.hash === "#statystyki") showTab("stats");
refresh().then(() => {
    const p = params.get("gracz");
    if (p && games.some((g) => g.players.includes(p))) openPlayer(p);
});
window.addEventListener("pageshow", (e) => e.persisted && refresh());
