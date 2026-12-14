// 7 Cudów Świata – jedna strona na dwie gry (siedem_cudow.html). Wymaga js/ui-core.js.
//   2 graczy   -> Pojedynek (7 Cudów Świata: Pojedynek), własna punktacja i natychmiastowe wygrane
//   3–7 graczy -> Klasyczna (7 Cudów Świata)
// Tabela wonders_games: game_number, created_at, mode, scores jsonb, victory, winners text[], img_url
// Wpis w scores: {player, <kategorie trybu>, total}; przy natychmiastowej wygranej punkty = null.
const MIN_PLAYERS = 2;
const MAX_PLAYERS = 7;
const FINISHED_PAGE = 15;

const PART = {
    military: { label: "Militaria", short: "Mil", color: "#f87171" },
    coins: { label: "Monety", short: "Mon", color: "#f59e0b" },
    wonders: { label: "Cuda", short: "Cud", color: "#d6a86a" },
    civil: { label: "Cywilne", short: "Cyw", color: "#60a5fa" },
    commerce: { label: "Handlowe", short: "Han", color: "#facc15" },
    guilds: { label: "Gildie", short: "Gil", color: "#c084fc" },
    science: { label: "Nauka", short: "Nau", color: "#4ade80" },
    progress: { label: "Postęp", short: "Pos", color: "#2dd4bf" },
};
// Kolejność jak w notesie do punktacji danej gry
const MODES = {
    duel: {
        name: "Pojedynek",
        icon: "⚔️",
        players: "2 graczy",
        parts: ["civil", "science", "commerce", "guilds", "wonders", "progress", "coins", "military"],
        hint: "Żetony postępu to osobna kategoria. Przy remisie wygrywa więcej punktów z budynków cywilnych (niebieskich).",
    },
    classic: {
        name: "Klasyczna",
        icon: "🏛️",
        players: "3–7 graczy",
        parts: ["military", "coins", "wonders", "civil", "commerce", "guilds", "science"],
        hint: "Militaria mogą być ujemne (żetony porażek). Przy remisie wygrywa więcej monet.",
    },
};
const VICTORY = {
    points: { name: "Na punkty", icon: "🏆" },
    military: { name: "Militarna", icon: "⚔️", long: "Natychmiastowa wygrana militarna" },
    science: { name: "Naukowa", icon: "🔬", long: "Natychmiastowa wygrana naukowa" },
};
const modeFor = (n) => (n === 2 ? "duel" : "classic");
const partsOf = (mode) => MODES[mode].parts;

let games = [];
let knownPlayers = [];
let activeFilter = "";
let statsMode = "all";
let showAll = false;
let editing = null;
let formVictory = "points";
let instantWinner = "";
let tieChoice = ""; // "" | imię | "__all__"

// ---------- dane ----------
async function loadData() {
    const rows = await sbFetchAll("wonders_games?select=*&order=game_number.desc");
    games = rows.map((g) => {
        const scores = (Array.isArray(g.scores) ? g.scores : []).map((s) => ({
            ...s,
            total: s.total == null ? null : Number(s.total),
        }));
        return { ...g, scores, winners: g.winners || [], victory: g.victory || "points" };
    });
    const list = (await getPlayersList()) || [];
    const names = new Set(list.map((p) => p.Name).filter(Boolean));
    games.forEach((g) => g.scores.forEach((s) => s.player && names.add(s.player)));
    knownPlayers = [...names].sort((a, b) => a.localeCompare(b, "pl"));
}

async function refresh() {
    try {
        await loadData();
        renderAll();
    } catch (err) {
        console.error("Błąd wczytywania gier 7 Cudów:", err);
        $("#games-list").innerHTML = '<div class="empty error">Nie udało się wczytać gier. Sprawdź połączenie i odśwież stronę.</div>';
    }
}

const isWin = (g, s) => g.winners.includes(s.player);
const chrono = (list) => [...list].sort((a, b) => a.game_number - b.game_number);
const ranked = (g) => [...g.scores].sort((a, b) => isWin(g, b) - isWin(g, a) || (b.total ?? -999) - (a.total ?? -999));
const inMode = (list, mode) => (mode === "all" ? list : list.filter((g) => g.mode === mode));

function entries(list = games) {
    return list.flatMap((g) => g.scores.map((s) => ({ ...s, win: isWin(g, s), game: g })));
}

function summarize(list) {
    const n = list.length;
    const wins = list.filter((e) => e.win).length;
    const pts = list.filter((e) => e.total != null);
    return {
        games: n,
        wins,
        rate: n ? (wins / n) * 100 : 0,
        avg: pts.length ? pts.reduce((a, e) => a + e.total, 0) / pts.length : null,
        best: pts.length ? Math.max(...pts.map((e) => e.total)) : null,
    };
}

function playerRows(list = games) {
    const all = entries(list);
    return [...new Set(all.map((e) => e.player))]
        .map((name) => {
            const mine = all.filter((e) => e.player === name);
            return {
                name,
                ...summarize(mine),
                duel: summarize(mine.filter((e) => e.game.mode === "duel")),
                classic: summarize(mine.filter((e) => e.game.mode === "classic")),
            };
        })
        .sort((a, b) => b.wins - a.wins || b.rate - a.rate || b.games - a.games);
}

// kto był wyżej: zwycięzca przed resztą, potem więcej punktów
function beats(g, a, b) {
    const aw = g.winners.includes(a.player);
    const bw = g.winners.includes(b.player);
    if (aw !== bw) return aw ? a.player : b.player;
    if (a.total != null && b.total != null && a.total !== b.total) return a.total > b.total ? a.player : b.player;
    return null;
}

function headToHead(list, only = null) {
    const pairs = new Map();
    for (const g of list) {
        const sc = g.scores;
        for (let i = 0; i < sc.length; i++)
            for (let j = i + 1; j < sc.length; j++) {
                const top = beats(g, sc[i], sc[j]);
                if (!top) continue;
                const [a, b] = [sc[i].player, sc[j].player].sort((x, y) => x.localeCompare(y, "pl"));
                if (only && a !== only && b !== only) continue;
                const key = `${a}\u0000${b}`;
                const p = pairs.get(key) ?? { a, b, aw: 0, bw: 0 };
                if (top === a) p.aw++;
                else p.bw++;
                pairs.set(key, p);
            }
    }
    return [...pairs.values()].sort((x, y) => y.aw + y.bw - (x.aw + x.bw));
}

const avgOf = (list, key) => {
    const v = list.map((e) => Number(e[key])).filter((n) => Number.isFinite(n));
    return v.length ? v.reduce((a, b) => a + b, 0) / v.length : null;
};

// ---------- render: nagłówek i gry ----------
function renderHero() {
    const rows = playerRows();
    const duel = games.filter((g) => g.mode === "duel").length;
    const classic = games.length - duel;
    $("#hero-summary").innerHTML = games.length
        ? `<div class="hero-count"><b>${games.length}</b> ${plural(games.length, "gra", "gry", "gier")} rozegranych <span class="muted small">· ⚔️ ${duel} · 🏛️ ${classic}</span></div>
           <div class="leader-strip">${rows
               .slice(0, 5)
               .map(
                   (p, i) => `
             <button type="button" class="leader ${i === 0 ? "is-top" : ""}" data-player="${esc(p.name)}">
               <span class="leader-wins">${p.wins}</span><span class="leader-name">${esc(p.name)}</span><span class="leader-sub">${pct(p.rate)} wygr.</span>
             </button>`,
               )
               .join("")}</div>`
        : '<div class="hero-count">Jeszcze żadnej gry – dodaj pierwszą!</div>';
}

function renderFilter() {
    const players = [...new Set(games.flatMap((g) => g.scores.map((s) => s.player)))].sort((a, b) => a.localeCompare(b, "pl"));
    const box = $("#player-filter");
    if (players.length < 3) {
        box.hidden = true;
        activeFilter = "";
        return;
    }
    box.hidden = false;
    box.innerHTML = ["", ...players]
        .map((p) => `<button type="button" class="chip ${p === activeFilter ? "is-on" : ""}" data-filter="${esc(p)}" aria-pressed="${p === activeFilter}">${p ? esc(p) : "Wszyscy"}</button>`)
        .join("");
}

const modeBadge = (mode) => `<span class="mode-badge mode-${mode}">${MODES[mode].icon} ${MODES[mode].name}</span>`;
const partHead = (k) => `<span class="bh" style="--pc:${PART[k].color}" title="${PART[k].label}">${PART[k].short}</span>`;

function gameCard(g) {
    const rows = ranked(g);
    const instant = g.victory !== "points";
    let note = "";
    if (instant) note = `${VICTORY[g.victory].icon} ${VICTORY[g.victory].name.toLowerCase()} wygrana`;
    else if (g.winners.length > 1) note = "remis!";
    else if (rows.length > 1 && rows[0].total != null && rows[1].total != null) {
        const m = rows[0].total - rows[1].total;
        note = m ? `przewaga ${m} pkt` : "remis rozstrzygnięty";
    }
    const parts = partsOf(g.mode);
    return `
    <details class="game" data-id="${g.id}">
      <summary>
        <div class="game-top"><span class="game-num">#${g.game_number}</span>${modeBadge(g.mode)}<span class="game-meta">${g.created_at ? `<span>${esc(dateLabel(g.created_at))}</span>` : ""}${note ? `<span>${note}</span>` : ""}</span><span class="game-chevron" aria-hidden="true"></span></div>
        <ol class="game-scores">
          ${rows
              .map(
                  (s) => `
            <li class="${isWin(g, s) ? "is-winner" : ""}">
              <span class="who"><span class="who-name">${isWin(g, s) ? '<span class="star" aria-label="zwycięzca">★</span>' : ""}${esc(s.player)}</span></span>
              <b class="pts">${s.total ?? (isWin(g, s) && instant ? VICTORY[g.victory].icon : "–")}</b>
            </li>`,
              )
              .join("")}
        </ol>
      </summary>
      <div class="game-detail">
        ${
            instant && rows.every((s) => s.total == null)
                ? `<p class="muted small instant-note">${VICTORY[g.victory].icon} ${VICTORY[g.victory].long} – punktów nie liczono.</p>`
                : `${instant ? `<p class="muted small instant-note">${VICTORY[g.victory].icon} ${VICTORY[g.victory].long}.</p>` : ""}
          <div class="breakdown" style="--cols:${parts.length + 1}">
              <span class="bh">Gracz</span>${parts.map(partHead).join("")}<span class="bh">Suma</span>
              ${rows
                  .map(
                      (s) => `<span class="bn ${isWin(g, s) ? "is-winner" : ""}">${esc(s.player)}</span>${parts
                          .map((k) => `<span>${s[k] ?? "–"}</span>`)
                          .join("")}<span class="bt">${s.total ?? "–"}</span>`,
                  )
                  .join("")}
            </div>
            <p class="part-legend">${parts.map((k) => `<span style="--pc:${PART[k].color}">${PART[k].short} = ${PART[k].label}</span>`).join("")}</p>`
        }
        <div class="game-actions">
          ${g.img_url ? `<a class="btn btn-ghost btn-sm" href="${esc(g.img_url)}" target="_blank" rel="noopener">🖼️ Zdjęcie planszy</a>` : '<span class="muted small" style="align-self:center">bez zdjęcia</span>'}
          <span class="spacer"></span>
          <button type="button" class="btn btn-ghost btn-sm" data-edit="${g.id}">Edytuj</button>
          <button type="button" class="btn btn-danger btn-sm" data-delete="${g.id}">Usuń</button>
        </div>
      </div>
    </details>`;
}

function renderGames() {
    const box = $("#games-list");
    const list = activeFilter ? games.filter((g) => g.scores.some((s) => s.player === activeFilter)) : games;
    if (!list.length) {
        box.innerHTML = games.length ? '<div class="empty">Brak gier z tym graczem.</div>' : '<div class="empty">Brak zapisanych gier. Kliknij „Nowa gra”, aby dodać pierwszą!</div>';
        return;
    }
    const shown = showAll ? list : list.slice(0, FINISHED_PAGE);
    box.innerHTML = shown.map(gameCard).join("") + (list.length > shown.length ? `<button type="button" id="show-more" class="btn btn-ghost btn-block more-btn">Pokaż wszystkie (${list.length})</button>` : "");
}

// ---------- render: statystyki ----------
const dot = (k) => `<i class="pdot" style="--pc:${PART[k].color}" aria-hidden="true"></i>`;

// Kategorie trybu: średnia wszystkich, średnia zwycięzców i kto jest w niej najlepszy
function categoryCard(mode, list) {
    const es = entries(list).filter((e) => e.total != null);
    if (!es.length) return "";
    const winners = es.filter((e) => e.win);
    const names = [...new Set(es.map((e) => e.player))];
    const cols = "grid-template-columns:minmax(0,1fr) 48px 56px minmax(0,1.1fr)";
    // „najlepszy” liczymy z min. 2 gier, chyba że nikt jeszcze nie ma 2
    const minGames = names.some((n) => es.filter((e) => e.player === n).length >= 2) ? 2 : 1;
    const rows = partsOf(mode).map((k) => {
        const leaders = names
            .map((n) => {
                const mine = es.filter((e) => e.player === n);
                return { n, games: mine.length, avg: avgOf(mine, k) };
            })
            .filter((p) => p.games >= minGames)
            .sort((a, b) => (b.avg ?? -99) - (a.avg ?? -99));
        const top = leaders[0];
        return `<div class="tr" style="${cols}"><span class="name">${dot(k)}${PART[k].label}</span><span>${fmt(avgOf(es, k))}</span><span>${fmt(avgOf(winners, k))}</span><span class="cat-best">${top ? `${esc(top.n)} <small>${fmt(top.avg)}</small>` : "–"}</span></div>`;
    });
    return `
    <section class="card">
      <h3>${MODES[mode].icon} ${MODES[mode].name}: skąd biorą się punkty</h3>
      <div class="tbl" role="table">
        <div class="tr th" style="${cols}"><span>Kategoria</span><span>Śr.</span><span>Śr. zwyc.</span><span>Najlepszy</span></div>
        ${rows.join("")}
      </div>
      <p class="note">Średnie z ${es.length} ${plural(es.length, "wyniku", "wyników", "wyników")} liczonych na punkty. „Najlepszy” – najwyższa średnia gracza w tej kategorii (z co najmniej 2 gier, gdy ktoś już tyle ma).</p>
    </section>`;
}

function victoryCard(list) {
    const duels = list.filter((g) => g.mode === "duel");
    if (!duels.length) return "";
    const rows = Object.entries(VICTORY).map(([k, v]) => {
        const n = duels.filter((g) => g.victory === k).length;
        return `<div class="bar"><span>${v.icon} ${v.name}</span><span class="bar-track"><span style="width:${(n / duels.length) * 100}%"></span></span><span class="bar-val">${n}× · ${fmt((n / duels.length) * 100, 0)}%</span></div>`;
    });
    return `
    <section class="card victory-card">
      <h3>⚔️ Jak kończą się pojedynki</h3>
      <div class="bars">${rows.join("")}</div>
      <p class="note">Z ${duels.length} ${plural(duels.length, "pojedynku", "pojedynków", "pojedynków")}. Militarna i naukowa to wygrane natychmiastowe – bez liczenia punktów.</p>
    </section>`;
}

function records(list) {
    const out = [];
    for (const mode of ["duel", "classic"]) {
        const es = entries(inMode(list, mode)).filter((e) => e.total != null);
        if (!es.length) continue;
        const top = es.reduce((a, e) => (e.total > a.total ? e : a));
        out.push({ ico: MODES[mode].icon, label: `Najwyższy wynik · ${MODES[mode].name.toLowerCase()}`, who: top.player, where: `gra #${top.game.game_number}`, val: `${top.total}` });
    }
    const margins = list
        .filter((g) => g.victory === "points" && g.winners.length === 1)
        .map((g) => {
            const r = ranked(g);
            return r[1] && r[0].total != null && r[1].total != null ? { g, m: r[0].total - r[1].total, who: r[0].player } : null;
        })
        .filter(Boolean);
    if (margins.length) {
        const big = margins.reduce((a, x) => (x.m > a.m ? x : a));
        out.push({ ico: "💥", label: "Największa przewaga", who: big.who, where: `gra #${big.g.game_number}`, val: `+${big.m}` });
    }
    const instant = list.filter((g) => g.victory !== "points");
    if (instant.length) {
        const by = new Map();
        instant.forEach((g) => g.winners.forEach((w) => by.set(w, (by.get(w) || 0) + 1)));
        const [who, n] = [...by.entries()].sort((a, b) => b[1] - a[1])[0];
        out.push({ ico: "⚡", label: "Najwięcej wygranych natychmiastowych", who, where: "militarne + naukowe", val: `${n}×` });
    }
    let streak = null;
    playerRows(list).forEach((p) => {
        let cur = 0;
        let best = 0;
        chrono(list).forEach((g) => {
            const s = g.scores.find((x) => x.player === p.name);
            if (!s) return;
            cur = isWin(g, s) ? cur + 1 : 0;
            best = Math.max(best, cur);
        });
        if (!streak || best > streak.n) streak = { who: p.name, n: best };
    });
    if (streak && streak.n > 1) out.push({ ico: "🔥", label: "Najdłuższa seria wygranych", who: streak.who, where: "gry pod rząd", val: `${streak.n}×` });
    return out;
}

function renderStats() {
    const box = $("#view-stats");
    if (!games.length) {
        box.innerHTML = '<div class="empty">Statystyki pojawią się po pierwszej rozgrywce.</div>';
        return;
    }
    const list = inMode(games, statsMode);
    const switcher = `<div class="chips mode-switch" role="group" aria-label="Tryb">${[
        ["all", "Wszystkie"],
        ["duel", "⚔️ Pojedynek"],
        ["classic", "🏛️ Klasyczna"],
    ]
        .map(([k, l]) => `<button type="button" class="chip ${statsMode === k ? "is-on" : ""}" data-smode="${k}" aria-pressed="${statsMode === k}">${l}</button>`)
        .join("")}</div>`;
    if (!list.length) {
        box.innerHTML = `${switcher}<div class="empty">Brak gier w tym trybie.</div>`;
        return;
    }
    const all = entries(list);
    const players = playerRows(list);
    const pts = all.filter((e) => e.total != null);
    const winPts = pts.filter((e) => e.win);
    const recs = records(list);
    const h2h = headToHead(list);
    const mixed = statsMode === "all";
    const kpi = (s) => (s.games ? `${s.wins}/${s.games}` : "–");

    box.innerHTML = `
    ${switcher}
    <div class="kpi-row">
      <div class="kpi"><b>${list.length}</b><span>${plural(list.length, "gra", "gry", "gier")}</span></div>
      ${
          mixed
              ? `<div class="kpi"><b>${list.filter((g) => g.mode === "duel").length}</b><span>⚔️ pojedynków</span></div>
                 <div class="kpi"><b>${list.filter((g) => g.mode === "classic").length}</b><span>🏛️ klasycznych</span></div>`
              : `<div class="kpi"><b>${fmt(avgOf(pts, "total"))}</b><span>śr. wynik gracza</span></div>
                 <div class="kpi"><b>${fmt(avgOf(winPts, "total"))}</b><span>śr. wynik zwycięzcy</span></div>`
      }
      <div class="kpi"><b>${players.length}</b><span>${plural(players.length, "gracz", "graczy", "graczy")}</span></div>
    </div>

    <section class="card">
      <h3>👤 Gracze</h3>
      <div class="player-grid">${players
          .map(
              (p) => `
        <button type="button" class="pcard" data-player="${esc(p.name)}">
          <span class="pcard-head"><span>${esc(p.name)}</span><b class="${wrClass(p.rate, 40)}">${pct(p.rate)}</b></span>
          <span class="pcard-kpis">${
              mixed
                  ? `<span><small>Gry</small><b>${p.games}</b></span><span><small>Wygrane</small><b>${p.wins}</b></span><span><small>⚔️ W/G</small><b>${kpi(p.duel)}</b></span><span><small>🏛️ W/G</small><b>${kpi(p.classic)}</b></span>`
                  : `<span><small>Gry</small><b>${p.games}</b></span><span><small>Wygrane</small><b>${p.wins}</b></span><span><small>Śr. pkt</small><b>${fmt(p.avg)}</b></span><span><small>Rekord</small><b>${p.best ?? "–"}</b></span>`
          }</span>
          <span class="pcard-more">Szczegóły i mocne strony ›</span>
        </button>`,
          )
          .join("")}</div>
      <p class="note">Winratio = wygrane / rozegrane gry. ${mixed ? "„W/G” – wygrane / gry w danym trybie. Średnie punkty zobaczysz po wybraniu trybu (punktacja obu gier jest inna)." : "Gry wygrane natychmiastowo bez punktów nie wliczają się do średniej."}</p>
    </section>

    ${statsMode !== "classic" ? victoryCard(list) : ""}
    ${statsMode !== "classic" ? categoryCard("duel", inMode(list, "duel")) : ""}
    ${statsMode !== "duel" ? categoryCard("classic", inMode(list, "classic")) : ""}

    ${recs.length ? `<section class="card"><h3>🏅 Rekordy</h3><div class="records">${recs.map((r) => `<div class="record"><span class="record-ico" aria-hidden="true">${r.ico}</span><span class="record-txt"><small>${esc(r.label)}</small><span>${esc(r.who)}</span><em>${esc(r.where)}</em></span><span class="record-val">${esc(r.val)}</span></div>`).join("")}</div></section>` : ""}

    ${
        h2h.length
            ? `<section class="card"><h3>🤝 Bezpośrednie starcia</h3><div class="h2h-list">${h2h
                  .slice(0, 8)
                  .map((p) => {
                      const n = p.aw + p.bw;
                      return `<div class="h2h"><div class="h2h-names"><span class="${p.aw >= p.bw ? "lead" : ""}">${esc(p.a)}</span><span class="h2h-score"><b>${p.aw}</b> : <b>${p.bw}</b></span><span class="${p.bw >= p.aw ? "lead" : ""}">${esc(p.b)}</span></div><div class="h2h-bar"><span style="width:${(p.aw / n) * 100}%"></span></div></div>`;
                  })
                  .join("")}</div><p class="note">Kto skończył wyżej w grach, w których grali razem (zwycięzca, a potem więcej punktów).</p></section>`
            : ""
    }`;
}

// ---------- karta gracza ----------
function profileTable(name, mode) {
    const es = entries(inMode(games, mode)).filter((e) => e.total != null);
    const mine = es.filter((e) => e.player === name);
    if (!mine.length) return { html: "", strong: null };
    const cols = "grid-template-columns:minmax(0,1fr) 52px 52px 56px";
    const rows = partsOf(mode).map((k) => {
        const me = avgOf(mine, k);
        const all = avgOf(es, k);
        return { k, me, all, diff: me != null && all != null ? me - all : null };
    });
    const strong = [...rows].filter((r) => r.diff != null).sort((a, b) => b.diff - a.diff)[0];
    const html = `
      <div class="tbl" role="table">
        <div class="tr th" style="${cols}"><span>Kategoria</span><span>Jego śr.</span><span>Śr. wsz.</span><span>Różnica</span></div>
        ${rows
            .map(
                (r) =>
                    `<div class="tr" style="${cols}"><span class="name">${dot(r.k)}${PART[r.k].label}</span><span>${fmt(r.me)}</span><span>${fmt(r.all)}</span><span><b class="${r.diff > 0.4 ? "pos" : r.diff < -0.4 ? "neg" : ""}">${r.diff == null ? "–" : (r.diff > 0 ? "+" : r.diff < 0 ? "−" : "") + fmt(Math.abs(r.diff))}</b></span></div>`,
            )
            .join("")}
      </div>
      <p class="note">Z ${mine.length} ${plural(mine.length, "gry", "gier", "gier")} liczonych na punkty. „Różnica” – o ile więcej (lub mniej) niż średnia wszystkich graczy.</p>`;
    return { html, strong };
}

function openPlayer(name) {
    const mine = entries().filter((e) => e.player === name);
    if (!mine.length) return;
    const s = summarize(mine);
    const d = summarize(mine.filter((e) => e.game.mode === "duel"));
    const c = summarize(mine.filter((e) => e.game.mode === "classic"));
    const byNum = (a, b) => b.game.game_number - a.game.game_number;
    const recent = [...mine].sort(byNum).slice(0, 6);
    const form = [...mine].sort(byNum).slice(0, 10).reverse();
    const others = headToHead(games, name).map((p) => (p.a === name ? { opp: p.b, w: p.aw, l: p.bw } : { opp: p.a, w: p.bw, l: p.aw }));
    const instMil = mine.filter((e) => e.win && e.game.victory === "military").length;
    const instSci = mine.filter((e) => e.win && e.game.victory === "science").length;
    const modeLine = (st) => (st.games ? `${st.wins}/${st.games} wygr. · ${pct(st.rate)}${st.avg != null ? ` · śr. ${fmt(st.avg)} · rekord ${st.best}` : ""}` : "jeszcze nie grał");
    const profD = profileTable(name, "duel");
    const profC = profileTable(name, "classic");
    const strongTxt = (p) => (p.strong && p.strong.diff > 0 ? `${PART[p.strong.k].label} <span>+${fmt(p.strong.diff)} pkt ponad średnią</span>` : "");
    const line = (label, val) => `<div class="tr" style="grid-template-columns:1fr auto"><span class="name">${label}</span><span>${val}</span></div>`;

    $("#player-title").textContent = name;
    $("#player-body").innerHTML = `
      <div class="kpi-row kpi-5">
        <div class="kpi"><b>${s.games}</b><span>gry</span></div>
        <div class="kpi"><b>${s.wins}</b><span>wygrane</span></div>
        <div class="kpi"><b class="${wrClass(s.rate, 40)}">${pct(s.rate)}</b><span>winratio</span></div>
        <div class="kpi"><b>${d.games ? `${d.wins}/${d.games}` : "–"}</b><span>⚔️ pojedynek</span></div>
        <div class="kpi"><b>${c.games ? `${c.wins}/${c.games}` : "–"}</b><span>🏛️ klasyczna</span></div>
      </div>
      <div class="form-strip" aria-label="Ostatnie gry: W wygrana, P przegrana"><span class="muted small">Forma</span>${form.map((e) => `<span class="dot ${e.win ? "w" : "l"}" title="#${e.game.game_number} · ${MODES[e.game.mode].name}">${e.win ? "W" : "P"}</span>`).join("")}</div>
      <div class="highlights">
        ${d.games ? `<div><small>⚔️ Pojedynek</small><b>${pct(d.rate)} wygranych</b><span>${modeLine(d)}${instMil || instSci ? ` · natychmiastowe: ⚔️ ${instMil}, 🔬 ${instSci}` : ""}</span></div>` : ""}
        ${c.games ? `<div><small>🏛️ Klasyczna</small><b>${pct(c.rate)} wygranych</b><span>${modeLine(c)}</span></div>` : ""}
        ${strongTxt(profD) ? `<div><small>Mocna strona w pojedynku</small><b>${dot(profD.strong.k)}${strongTxt(profD)}</b></div>` : ""}
        ${strongTxt(profC) ? `<div><small>Mocna strona w klasycznej</small><b>${dot(profC.strong.k)}${strongTxt(profC)}</b></div>` : ""}
      </div>
      ${profD.html ? `<h4 class="sub">⚔️ Pojedynek – kategorie</h4>${profD.html}` : ""}
      ${profC.html ? `<h4 class="sub">🏛️ Klasyczna – kategorie</h4>${profC.html}` : ""}
      ${others.length ? `<h4 class="sub">Bezpośrednie starcia</h4><div class="tbl">${others.map((o) => line(`vs ${esc(o.opp)}`, `<b class="${o.w > o.l ? "pos" : o.w < o.l ? "neg" : ""}">${o.w} : ${o.l}</b>`)).join("")}</div>` : ""}
      <h4 class="sub">Ostatnie gry</h4>
      <div class="recent">${recent
          .map(
              (e) =>
                  `<div class="${e.win ? "is-win" : ""}"><span>#${e.game.game_number} · ${MODES[e.game.mode].icon} ${MODES[e.game.mode].name}</span><b>${e.win ? "★ " : ""}${e.total != null ? `${e.total} pkt` : e.game.victory !== "points" ? VICTORY[e.game.victory].name.toLowerCase() : "–"}</b></div>`,
          )
          .join("")}</div>`;
    openSheet("#player-sheet");
}

// ---------- formularz ----------
function playerOptions(selected = "") {
    const list = [...new Set([...knownPlayers, ...(selected ? [selected] : [])])].sort((a, b) => a.localeCompare(b, "pl"));
    return `<option value="">Wybierz…</option>` + list.map((p) => `<option value="${esc(p)}" ${p === selected ? "selected" : ""}>${esc(p)}</option>`).join("") + `<option value="__new__">＋ Nowy gracz…</option>`;
}

const currentMode = () => modeFor($$(".pblock").length);

function partsHtml(mode, values = {}) {
    return partsOf(mode)
        .map(
            (k) => `
      <label class="field field-num" style="--pc:${PART[k].color}"><span>${PART[k].label}</span>
        <input class="input f-part" data-part="${k}" type="number" inputmode="${mode === "classic" && k === "military" ? "text" : "numeric"}" ${mode === "classic" && k === "military" ? 'min="-6"' : 'min="0"'} step="1" value="${values[k] ?? ""}" placeholder="0" />
      </label>`,
        )
        .join("");
}

function playerBlock(s = {}, mode = "classic") {
    const el = document.createElement("fieldset");
    el.className = "pblock";
    el.innerHTML = `
      <legend class="sr-only">Gracz</legend>
      <div class="pblock-head">
        <span class="pblock-num"></span>
        <span class="pblock-total" aria-live="polite"><b>0</b> pkt</span>
        <button type="button" class="icon-btn icon-btn-sm" data-remove aria-label="Usuń gracza z gry">✕</button>
      </div>
      <label class="field"><span>Gracz</span><select class="input f-player">${playerOptions(s.player)}</select></label>
      <div class="parts-grid wonders-parts">${partsHtml(mode, s)}</div>`;
    return el;
}

function readValues(b) {
    const v = {};
    $$(".f-part", b).forEach((i) => (v[i.dataset.part] = i.value));
    return v;
}

// Po dodaniu/usunięciu gracza tryb może się zmienić – przebudowujemy pola kategorii
function syncMode() {
    const blocks = $$(".pblock");
    const mode = currentMode();
    blocks.forEach((b, i) => {
        $(".pblock-num", b).textContent = `Gracz ${i + 1}`;
        $("[data-remove]", b).hidden = blocks.length <= MIN_PLAYERS;
        if (b.dataset.mode !== mode) {
            const grid = $(".wonders-parts", b);
            grid.innerHTML = partsHtml(mode, readValues(b));
            b.dataset.mode = mode;
        }
    });
    $("#add-player-row").hidden = blocks.length >= MAX_PLAYERS;
    const m = MODES[mode];
    $("#mode-banner").className = `mode-banner mode-${mode}`;
    $("#mode-banner").innerHTML = `<b>${m.icon} ${mode === "duel" ? "7 Cudów Świata: Pojedynek" : "7 Cudów Świata"}</b><span>${m.players} · ${esc(m.hint)}</span>`;
    $("#victory-box").hidden = mode !== "duel";
    if (mode !== "duel") formVictory = "points";
    renderVictory();
    updateTotals();
}

function renderVictory() {
    $("#victory-options").innerHTML = Object.entries(VICTORY)
        .map(([k, v]) => `<button type="button" class="chip ${formVictory === k ? "is-on" : ""}" data-victory="${k}" aria-pressed="${formVictory === k}">${v.icon} ${v.name}</button>`)
        .join("");
    const instant = formVictory !== "points" && currentMode() === "duel";
    $("#game-form").classList.toggle("is-instant", instant);
    $("#instant-box").hidden = !instant;
    if (instant) {
        const names = $$(".f-player").map((s) => s.value).filter((v) => v && v !== "__new__");
        if (!names.includes(instantWinner)) instantWinner = "";
        $("#instant-options").innerHTML = names.length
            ? names.map((n) => `<button type="button" class="chip ${n === instantWinner ? "is-on" : ""}" data-instant="${esc(n)}" aria-pressed="${n === instantWinner}">${esc(n)}</button>`).join("")
            : '<span class="muted small">Najpierw wybierz graczy.</span>';
    }
}

function readRows() {
    return $$(".pblock").map((b) => {
        const row = { player: $(".f-player", b).value };
        let total = 0;
        $$(".f-part", b).forEach((i) => {
            const n = parseInt(i.value, 10);
            row[i.dataset.part] = Number.isFinite(n) ? n : 0;
            total += row[i.dataset.part];
        });
        row.total = total;
        return row;
    });
}

// Zwycięzcy wg punktów i zasad remisu danego trybu.
// Zwraca {winners, needChoice, tied, info}
function resolveWinners(rows, mode) {
    const named = rows.filter((r) => r.player && r.player !== "__new__");
    if (!named.length) return { winners: [], needChoice: false, tied: [], info: "" };
    const best = Math.max(...named.map((r) => r.total));
    let tied = named.filter((r) => r.total === best);
    if (tied.length === 1) return { winners: [tied[0].player], needChoice: false, tied: [], info: "" };
    const key = mode === "duel" ? "civil" : "coins";
    const label = mode === "duel" ? "punkty z budynków cywilnych" : "punkty z monet";
    const bestKey = Math.max(...tied.map((r) => r[key]));
    const after = tied.filter((r) => r[key] === bestKey);
    if (after.length === 1) return { winners: [after[0].player], needChoice: false, tied: [], info: `Remis ${best} pkt – rozstrzyga ${label}: wygrywa <b>${esc(after[0].player)}</b>.` };
    if (mode === "duel") return { winners: after.map((r) => r.player), needChoice: false, tied: [], info: `Pełny remis (te same punkty i budynki cywilne) – zgodnie z zasadami wygrywają obaj.` };
    // klasyczna: przy remisie liczy się liczba monet, a my znamy tylko punkty z monet (1 pkt = 3 monety)
    return {
        winners: tieChoice === "__all__" ? after.map((r) => r.player) : after.some((r) => r.player === tieChoice) ? [tieChoice] : [],
        needChoice: true,
        tied: after,
        info: `Remis ${best} pkt i te same punkty z monet. Kto miał więcej monet?`,
    };
}

function updateTotals() {
    const rows = readRows();
    const mode = currentMode();
    $$(".pblock").forEach((b, i) => ($(".pblock-total b", b).textContent = rows[i].total));
    const box = $("#tie-box");
    if (formVictory !== "points") {
        box.hidden = true;
        $$(".pblock").forEach((b) => b.classList.remove("is-leading"));
        return;
    }
    const r = resolveWinners(rows, mode);
    $$(".pblock").forEach((b, i) => b.classList.toggle("is-leading", r.winners.length === 1 && rows[i].player === r.winners[0] && rows.some((x) => x.total)));
    box.hidden = !r.info;
    $("#tie-info").innerHTML = r.info;
    $("#tie-options").innerHTML = r.needChoice
        ? [...r.tied.map((t) => [t.player, esc(t.player)]), ["__all__", "Nie wiemy – remis"]]
              .map(([v, l]) => `<button type="button" class="chip ${tieChoice === v ? "is-on" : ""}" data-tie="${esc(v)}" aria-pressed="${tieChoice === v}">${l}</button>`)
              .join("")
        : "";
}

function openForm(game = null) {
    editing = game;
    formVictory = game?.victory || "points";
    instantWinner = game && game.victory !== "points" ? game.winners[0] || "" : "";
    tieChoice = "";
    const next = Math.max(0, ...games.map((g) => g.game_number || 0)) + 1;
    $("#form-title").textContent = game ? `Edycja gry #${game.game_number}` : `Nowa gra #${next}`;
    let rows = game ? game.scores : games[0] ? games[0].scores.map((s) => ({ player: s.player })) : [{}, {}];
    if (rows.length < MIN_PLAYERS) rows = [...rows, ...Array(MIN_PLAYERS - rows.length).fill({})];
    const mode = modeFor(rows.length);
    $("#form-players").innerHTML = "";
    rows.forEach((s) => {
        const b = playerBlock(s, mode);
        b.dataset.mode = mode;
        $("#form-players").appendChild(b);
    });
    // przy edycji remisu w klasycznej przywracamy wybór
    if (game && game.mode === "classic" && game.victory === "points") {
        const r = resolveWinners(game.scores, "classic");
        if (r.needChoice) tieChoice = game.winners.length > 1 ? "__all__" : game.winners[0] || "";
    }
    $("#f-img").value = "";
    $("#f-img-current").textContent = game?.img_url ? "(jest – wybierz nowe, żeby podmienić)" : "";
    $("#form-error").hidden = true;
    syncMode();
    openSheet("#game-sheet");
}

function showFormError(m) {
    const el = $("#form-error");
    el.textContent = m;
    el.hidden = !m;
    if (m) el.scrollIntoView({ block: "nearest", behavior: "smooth" });
}

async function createPlayer(name) {
    const res = await fetch(`${SUPABASE_URL}/rest/v1/Players`, { method: "POST", headers: sbHeaders({ Prefer: "return=minimal" }), body: JSON.stringify({ Name: name }) });
    if (!res.ok && res.status !== 409) throw new Error((await res.text()) || res.statusText);
    if (!knownPlayers.includes(name)) knownPlayers = [...knownPlayers, name].sort((a, b) => a.localeCompare(b, "pl"));
}

async function saveForm(ev) {
    ev.preventDefault();
    showFormError("");
    const mode = currentMode();
    const instant = mode === "duel" && formVictory !== "points";
    const rows = readRows();
    for (const [i, r] of rows.entries()) if (!r.player || r.player === "__new__") return showFormError(`Wybierz gracza nr ${i + 1}.`);
    if (new Set(rows.map((r) => r.player)).size !== rows.length) return showFormError("Ten sam gracz jest wybrany dwa razy.");

    let winners;
    let scores;
    if (instant) {
        if (!instantWinner) return showFormError("Zaznacz, kto wygrał natychmiastowo.");
        winners = [instantWinner];
        // punktów przy natychmiastowej wygranej się nie liczy
        scores = rows.map((r) => {
            const s = { player: r.player, total: null };
            partsOf(mode).forEach((k) => (s[k] = null));
            return s;
        });
    } else {
        const blank = $$(".pblock").find((b) => $$(".f-part", b).every((i) => i.value.trim() === ""));
        if (blank) return showFormError(`Wpisz punkty gracza ${$(".f-player", blank).value}.`);
        for (const r of rows) {
            if (mode === "classic" && r.military < -6) return showFormError(`Militaria gracza ${r.player}: najmniej −6.`);
            const neg = partsOf(mode).find((k) => !(mode === "classic" && k === "military") && r[k] < 0);
            if (neg) return showFormError(`${PART[neg].label} gracza ${r.player} nie mogą być ujemne.`);
        }
        const res = resolveWinners(rows, mode);
        if (res.needChoice && !res.winners.length) return showFormError("Remis – zaznacz, kto miał więcej monet.");
        winners = res.winners;
        scores = rows.map((r) => {
            const s = { player: r.player };
            partsOf(mode).forEach((k) => (s[k] = r[k]));
            s.total = r.total;
            return s;
        });
    }

    const btn = $("#form-save");
    btn.disabled = true;
    btn.textContent = "Zapisywanie…";
    try {
        let img = editing?.img_url || null;
        if ($("#f-img").files.length) {
            img = await addBoardImage($("#f-img"));
            if (!img) throw new Error("Nie udało się wysłać zdjęcia.");
        }
        const body = { mode, scores, victory: instant ? formVictory : "points", winners, img_url: img };
        let res;
        if (editing) res = await fetch(`${SUPABASE_URL}/rest/v1/wonders_games?id=eq.${editing.id}`, { method: "PATCH", headers: sbHeaders({ Prefer: "return=minimal" }), body: JSON.stringify(body) });
        else {
            body.game_number = Math.max(0, ...games.map((g) => g.game_number || 0)) + 1;
            res = await fetch(`${SUPABASE_URL}/rest/v1/wonders_games`, { method: "POST", headers: sbHeaders({ Prefer: "return=minimal" }), body: JSON.stringify(body) });
        }
        if (!res.ok) throw new Error((await res.text()) || res.statusText);
        closeSheet($("#game-sheet"));
        await refresh();
    } catch (e) {
        console.error("Błąd zapisu gry 7 Cudów:", e);
        showFormError(e.message || "Nie udało się zapisać gry.");
    } finally {
        btn.disabled = false;
        btn.textContent = "Zapisz grę";
    }
}

async function deleteGame(id) {
    const g = games.find((x) => x.id === id);
    if (!g || !confirm(`Usunąć grę #${g.game_number} (${MODES[g.mode].name})?`)) return;
    const res = await fetch(`${SUPABASE_URL}/rest/v1/wonders_games?id=eq.${id}`, { method: "DELETE", headers: sbHeaders() });
    if (!res.ok) return alert("Nie udało się usunąć gry.");
    await refresh();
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

document.addEventListener("click", (ev) => {
    const t = ev.target;
    const tab = t.closest(".tab");
    if (tab) return showTab(tab.dataset.tab);
    const sm = t.closest("[data-smode]");
    if (sm) {
        statsMode = sm.dataset.smode;
        return renderStats();
    }
    const f = t.closest("[data-filter]");
    if (f) {
        activeFilter = f.dataset.filter;
        renderFilter();
        return renderGames();
    }
    if (t.closest("#show-more")) {
        showAll = true;
        return renderGames();
    }
    const pl = t.closest("[data-player]");
    if (pl) return openPlayer(pl.dataset.player);
    if (t.closest("#fab")) return openForm();
    const ed = t.closest("[data-edit]");
    if (ed) return openForm(games.find((g) => g.id === Number(ed.dataset.edit)));
    const del = t.closest("[data-delete]");
    if (del) return deleteGame(Number(del.dataset.delete));
    if (t.closest("#add-player-row")) {
        const b = playerBlock({}, currentMode());
        b.dataset.mode = currentMode();
        $("#form-players").appendChild(b);
        return syncMode();
    }
    const rm = t.closest("[data-remove]");
    if (rm) {
        rm.closest(".pblock").remove();
        return syncMode();
    }
    const v = t.closest("[data-victory]");
    if (v) {
        formVictory = v.dataset.victory;
        $("#form-error").hidden = true;
        renderVictory();
        return updateTotals();
    }
    const iw = t.closest("[data-instant]");
    if (iw) {
        instantWinner = iw.dataset.instant;
        $("#form-error").hidden = true;
        return renderVictory();
    }
    const tie = t.closest("[data-tie]");
    if (tie) {
        tieChoice = tie.dataset.tie;
        $("#form-error").hidden = true;
        return updateTotals();
    }
});

document.addEventListener("change", async (ev) => {
    if (ev.target.closest("#game-form")) $("#form-error").hidden = true;
    const sel = ev.target.closest(".f-player");
    if (!sel) return;
    if (sel.value === "__new__") {
        const name = (prompt("Imię nowego gracza:") || "").trim();
        if (!name) sel.value = "";
        else
            try {
                await createPlayer(name);
                $$(".f-player").forEach((s) => {
                    const keep = s === sel ? name : s.value;
                    s.innerHTML = playerOptions(keep);
                    s.value = keep;
                });
            } catch (e) {
                sel.value = "";
                showFormError("Nie udało się dodać gracza.");
            }
    }
    renderVictory();
    updateTotals();
});
document.addEventListener("input", (ev) => {
    if (!ev.target.closest("#game-form")) return;
    $("#form-error").hidden = true;
    if (ev.target.matches(".f-part")) {
        tieChoice = "";
        updateTotals();
    }
});
document.addEventListener("focusin", (ev) => {
    if (ev.target.matches?.(".f-part")) setTimeout(() => ev.target.select(), 0);
});
$("#game-form").addEventListener("submit", saveForm);

const params = new URLSearchParams(location.search);
if (location.hash === "#statystyki") showTab("stats");
refresh().then(() => {
    const p = params.get("gracz");
    if (p && games.some((g) => g.scores.some((s) => s.player === p))) openPlayer(p);
});
