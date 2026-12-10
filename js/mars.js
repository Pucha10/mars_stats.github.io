// Terraformacja Marsa – gry z dowolnymi graczami (1–5).
// Tabela Supabase: mars_games (game_number, created_at, scores jsonb, winner, generations,
// map, img_url, comment, score_only, legacy_id). Wpis w scores:
// {player, corp, wt, awards, titles, board, cards, total}
const MAX_PLAYERS = 5;
const SCORE_ONLY_NOTE = "Gra wczytana tylko do wyniku, nie mamy konkretnych statystyk";
const PARTS = [
    { key: "wt", label: "WT", short: "WT", def: 20 },
    { key: "awards", label: "Nagrody", short: "Nagr.", def: 0 },
    { key: "titles", label: "Tytuły", short: "Tyt.", def: 0 },
    { key: "board", label: "Plansza", short: "Plan.", def: 0 },
    { key: "cards", label: "Karty", short: "Karty", def: 0 },
];

let games = [];
let knownPlayers = [];
let activeFilter = "";
let editingGame = null; // null = nowa gra
let tieWinner = "";

// ---------- pomocnicze ----------
const $ = (sel, root = document) => root.querySelector(sel);
const $$ = (sel, root = document) => [...root.querySelectorAll(sel)];
const esc = (s) =>
    String(s ?? "").replace(
        /[&<>"']/g,
        (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c],
    );
const fmt = (n, digits = 1) => {
    if (n == null || Number.isNaN(n)) return "–";
    const r = Math.round(n * 10 ** digits) / 10 ** digits;
    return r.toLocaleString("pl-PL", { maximumFractionDigits: digits });
};
const pct = (n) => `${fmt(n)}%`;
const wrClass = (r) => (r >= 55 ? "good" : r <= 35 ? "bad" : "mid");
const corpLabel = (c) =>
    c
        ? c
              .toLocaleLowerCase("pl-PL")
              .replace(/(^|[\s-])(\p{L})/gu, (m, sep, ch) => sep + ch.toLocaleUpperCase("pl-PL"))
        : "";
const mapLabel = (m) => (m ? m.charAt(0) + m.slice(1).toLocaleLowerCase("pl-PL") : "");
const gamesWord = (n) =>
    n === 1 ? "gra" : n % 10 >= 2 && n % 10 <= 4 && (n % 100 < 10 || n % 100 >= 20) ? "gry" : "gier";
const dateLabel = (iso) =>
    iso
        ? new Date(iso).toLocaleDateString("pl-PL", { day: "numeric", month: "short", year: "numeric" })
        : "";
const headers = (extra = {}) => ({
    apikey: SUPABASE_KEY,
    Authorization: `Bearer ${SUPABASE_KEY}`,
    "Content-Type": "application/json",
    ...extra,
});

// Kto wygrał: zapisany winner, a gdy go brak – najwyższy wynik
function winnerOf(g) {
    if (g.winner && g.scores.some((s) => s.player === g.winner)) return g.winner;
    return [...g.scores].sort((a, b) => (b.total || 0) - (a.total || 0))[0]?.player;
}
// Wyniki gry od zwycięzcy w dół
function rankedScores(g) {
    const w = winnerOf(g);
    return [...g.scores].sort(
        (a, b) => (b.player === w) - (a.player === w) || (b.total || 0) - (a.total || 0),
    );
}

// ---------- dane ----------
async function loadGames() {
    const res = await fetch(`${SUPABASE_URL}/rest/v1/mars_games?order=game_number.desc,id.desc`, {
        headers: headers(),
    });
    if (!res.ok) throw new Error((await res.text()) || res.statusText);
    games = (await res.json()).map((g) => ({ ...g, scores: Array.isArray(g.scores) ? g.scores : [] }));
}

async function loadPlayers() {
    const list = (await getPlayersList()) || [];
    const names = new Set(list.map((p) => p.Name).filter(Boolean));
    games.forEach((g) => g.scores.forEach((s) => s.player && names.add(s.player)));
    knownPlayers = [...names].sort((a, b) => a.localeCompare(b, "pl"));
}

async function createPlayer(name) {
    const res = await fetch(`${SUPABASE_URL}/rest/v1/Players`, {
        method: "POST",
        headers: headers({ Prefer: "return=minimal" }),
        body: JSON.stringify({ Name: name }),
    });
    // 409 = gracz już istnieje – to nam nie przeszkadza
    if (!res.ok && res.status !== 409) throw new Error((await res.text()) || res.statusText);
    if (!knownPlayers.includes(name)) {
        knownPlayers.push(name);
        knownPlayers.sort((a, b) => a.localeCompare(b, "pl"));
    }
}

async function refresh() {
    try {
        await loadGames();
        await loadPlayers();
        renderAll();
    } catch (err) {
        console.error("Błąd wczytywania gier:", err);
        $("#games-list").innerHTML =
            '<div class="empty error">Nie udało się wczytać gier. Sprawdź połączenie i odśwież stronę.</div>';
    }
}

// ---------- statystyki (wspólne) ----------
// Spłaszcza gry do wpisów gracza: {player, corp, total, parts, win, detailed, game}
function entries() {
    const out = [];
    for (const g of games) {
        const w = winnerOf(g);
        for (const s of g.scores)
            out.push({
                ...s,
                total: Number(s.total) || 0,
                win: s.player === w,
                detailed: !g.score_only,
                game: g,
            });
    }
    return out;
}

function summarize(list) {
    const detailed = list.filter((e) => e.detailed);
    const games = list.length;
    const wins = list.filter((e) => e.win).length;
    const sum = (k) => detailed.reduce((acc, e) => acc + (Number(e[k]) || 0), 0);
    const avgOf = (k) => (detailed.length ? sum(k) / detailed.length : null);
    return {
        games,
        wins,
        losses: games - wins,
        rate: games ? (wins / games) * 100 : 0,
        avg: avgOf("total"),
        best: detailed.length ? Math.max(...detailed.map((e) => e.total)) : null,
        parts: Object.fromEntries(PARTS.map((p) => [p.key, avgOf(p.key)])),
        detailedCount: detailed.length,
    };
}

function playerRows() {
    const all = entries();
    const names = [...new Set(all.map((e) => e.player))];
    return names
        .map((name) => ({ name, ...summarize(all.filter((e) => e.player === name)) }))
        .sort((a, b) => b.wins - a.wins || b.rate - a.rate || b.games - a.games);
}

// ---------- render: nagłówek ----------
function renderHero() {
    const rows = playerRows();
    const total = games.length;
    $("#hero-summary").innerHTML = total
        ? `<div class="hero-count"><b>${total}</b> ${gamesWord(total)} rozegranych</div>
           <div class="leader-strip">
             ${rows
                 .slice(0, 4)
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
        : '<div class="hero-count">Jeszcze żadnej gry – dodaj pierwszą!</div>';
}

// ---------- render: lista gier ----------
function renderFilter() {
    const players = [...new Set(entries().map((e) => e.player))].sort((a, b) => a.localeCompare(b, "pl"));
    const box = $("#player-filter");
    if (players.length < 3) {
        box.innerHTML = "";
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

function renderGames() {
    const list = $("#games-list");
    const shown = activeFilter ? games.filter((g) => g.scores.some((s) => s.player === activeFilter)) : games;
    if (!shown.length) {
        list.innerHTML = games.length
            ? '<div class="empty">Brak gier z tym graczem.</div>'
            : '<div class="empty">Brak zapisanych gier. Kliknij „Nowa gra”, aby dodać pierwszą!</div>';
        return;
    }
    list.innerHTML = shown.map(gameCard).join("");
}

function gameCard(g) {
    const ranked = rankedScores(g);
    const w = winnerOf(g);
    const meta = [
        g.map ? `<span>📍 ${esc(mapLabel(g.map))}</span>` : "",
        g.generations ? `<span>⏳ ${g.generations} pok.</span>` : "",
        g.created_at && !g.legacy_id ? `<span>${esc(dateLabel(g.created_at))}</span>` : "",
    ].join("");
    return `
    <details class="game" data-id="${g.id}">
      <summary>
        <div class="game-top">
          <span class="game-num">#${g.game_number}</span>
          <span class="game-meta">${meta}</span>
          <span class="game-chevron" aria-hidden="true"></span>
        </div>
        <ol class="game-scores">
          ${ranked
              .map(
                  (s) => `
            <li class="${s.player === w ? "is-winner" : ""}">
              <span class="who">
                <span class="who-name">${s.player === w ? '<span class="star" aria-label="zwycięzca">★</span>' : ""}${esc(s.player)}</span>
                ${s.corp ? `<span class="who-corp">${esc(corpLabel(s.corp))}</span>` : ""}
              </span>
              <b class="pts">${g.score_only && !s.total ? "–" : s.total}</b>
            </li>`,
              )
              .join("")}
        </ol>
      </summary>
      <div class="game-detail">
        ${
            g.score_only
                ? '<p class="muted small">Gra zapisana tylko z wynikiem – bez rozbicia punktów.</p>'
                : `<div class="breakdown" style="--cols:${PARTS.length + 1}">
              <span class="bh">Gracz</span>${PARTS.map((p) => `<span class="bh">${p.short}</span>`).join("")}<span class="bh">Suma</span>
              ${ranked
                  .map(
                      (s) => `<span class="bn ${s.player === w ? "is-winner" : ""}">${esc(s.player)}</span>${PARTS.map(
                          (p) => `<span>${Number(s[p.key]) || 0}</span>`,
                      ).join("")}<span class="bt">${s.total}</span>`,
                  )
                  .join("")}
            </div>`
        }
        ${g.comment && g.comment !== SCORE_ONLY_NOTE ? `<p class="comment">„${esc(g.comment)}”</p>` : ""}
        <div class="game-actions">
          ${g.img_url ? `<a class="btn btn-ghost btn-sm" href="${esc(g.img_url)}" target="_blank" rel="noopener">🖼️ Zdjęcie</a>` : ""}
          <span class="spacer"></span>
          <button type="button" class="btn btn-ghost btn-sm" data-edit="${g.id}">Edytuj</button>
          <button type="button" class="btn btn-danger btn-sm" data-delete="${g.id}">Usuń</button>
        </div>
      </div>
    </details>`;
}

// ---------- render: statystyki ----------
function corpTable(rows, { emptyNote = "" } = {}) {
    if (!rows.length) return `<p class="muted small">${emptyNote || "Brak danych."}</p>`;
    return `
    <div class="tbl tbl-corp" role="table">
      <div class="tr th" role="row"><span role="columnheader">Korporacja</span><span role="columnheader">Gry</span><span role="columnheader">Wygr.</span><span role="columnheader">Win %</span><span role="columnheader">Śr. pkt</span><span role="columnheader" class="hide-xs">Rekord</span></div>
      ${rows
          .map(
              (c) => `
        <div class="tr" role="row">
          <span role="cell" class="name">${esc(corpLabel(c.name))}</span>
          <span role="cell">${c.games}</span>
          <span role="cell">${c.wins}</span>
          <span role="cell"><b class="${wrClass(c.rate)}">${pct(c.rate)}</b></span>
          <span role="cell">${fmt(c.avg)}</span>
          <span role="cell" class="hide-xs">${c.best ?? "–"}</span>
        </div>`,
          )
          .join("")}
    </div>`;
}

function corpRowsFor(list) {
    const withCorp = list.filter((e) => e.corp);
    const names = [...new Set(withCorp.map((e) => e.corp))];
    return names
        .map((name) => ({ name, ...summarize(withCorp.filter((e) => e.corp === name)) }))
        .sort((a, b) => b.games - a.games || b.rate - a.rate || (b.avg || 0) - (a.avg || 0));
}

function headToHead() {
    const pairs = new Map();
    for (const g of games) {
        const ranked = rankedScores(g).map((s) => s.player);
        for (let i = 0; i < ranked.length; i++)
            for (let j = i + 1; j < ranked.length; j++) {
                const [a, b] = [ranked[i], ranked[j]].sort((x, y) => x.localeCompare(y, "pl"));
                const key = `${a}\u0000${b}`;
                const p = pairs.get(key) ?? { a, b, aw: 0, bw: 0 };
                if (ranked[i] === a) p.aw++;
                else p.bw++;
                pairs.set(key, p);
            }
    }
    return [...pairs.values()].sort((x, y) => y.aw + y.bw - (x.aw + x.bw));
}

function renderStats() {
    const box = $("#view-stats");
    if (!games.length) {
        box.innerHTML = '<div class="empty">Statystyki pojawią się po pierwszej rozegranej grze.</div>';
        return;
    }
    const all = entries();
    const players = playerRows();
    const corps = corpRowsFor(all).sort(
        (a, b) => b.rate - a.rate || b.games - a.games || (b.avg || 0) - (a.avg || 0),
    );
    const unplayed = corporations.filter((c) => !corps.some((r) => r.name === c)).sort((a, b) => a.localeCompare(b, "pl"));
    const h2h = headToHead();

    const mapCounts = new Map();
    games.forEach((g) => g.map && mapCounts.set(g.map, (mapCounts.get(g.map) || 0) + 1));
    const withMap = [...mapCounts.values()].reduce((a, b) => a + b, 0);
    const mapRows = [...new Set([...maps, ...mapCounts.keys()])]
        .map((m) => {
            const gs = games.filter((g) => g.map === m);
            const gens = gs.filter((g) => g.generations > 0);
            return {
                name: m,
                count: gs.length,
                share: withMap ? (gs.length / withMap) * 100 : 0,
                gens: gens.length ? gens.reduce((a, g) => a + g.generations, 0) / gens.length : null,
            };
        })
        .sort((a, b) => b.count - a.count);

    const genGames = games.filter((g) => g.generations > 0);
    const avgGen = genGames.length ? genGames.reduce((a, g) => a + g.generations, 0) / genGames.length : null;
    const detailedWins = all.filter((e) => e.win && e.detailed);
    const avgWin = detailedWins.length ? detailedWins.reduce((a, e) => a + e.total, 0) / detailedWins.length : null;
    const top = all.filter((e) => e.detailed).sort((a, b) => b.total - a.total)[0];

    box.innerHTML = `
    <div class="kpi-row">
      <div class="kpi"><b>${games.length}</b><span>${gamesWord(games.length)}</span></div>
      <div class="kpi"><b>${fmt(avgGen)}</b><span>śr. pokoleń</span></div>
      <div class="kpi"><b>${fmt(avgWin)}</b><span>śr. wynik zwycięzcy</span></div>
      <div class="kpi"><b>${top ? top.total : "–"}</b><span>${top ? `rekord · ${esc(top.player)}` : "rekord"}</span></div>
    </div>

    <section class="card">
      <h3>👤 Gracze</h3>
      <div class="player-grid">
        ${players
            .map(
                (p) => `
          <button type="button" class="pcard" data-player="${esc(p.name)}">
            <span class="pcard-head"><span>${esc(p.name)}</span><b class="${wrClass(p.rate)}">${pct(p.rate)}</b></span>
            <span class="pcard-kpis">
              <span><small>Gry</small><b>${p.games}</b></span>
              <span><small>Wygrane</small><b>${p.wins}</b></span>
              <span><small>Śr. pkt</small><b>${fmt(p.avg)}</b></span>
              <span><small>Rekord</small><b>${p.best ?? "–"}</b></span>
            </span>
            <span class="pcard-more">Szczegóły i korporacje ›</span>
          </button>`,
            )
            .join("")}
      </div>
      <p class="note">Winratio = wygrane / rozegrane gry. Średnie punkty liczone tylko z gier z pełnym zapisem punktów.</p>
    </section>

    ${
        h2h.length
            ? `<section class="card">
      <h3>⚔️ Pojedynki</h3>
      <div class="h2h-list">
        ${h2h
            .map((p) => {
                const n = p.aw + p.bw;
                return `
          <div class="h2h">
            <div class="h2h-names"><span class="${p.aw >= p.bw ? "lead" : ""}">${esc(p.a)}</span><span class="h2h-score"><b>${p.aw}</b> : <b>${p.bw}</b></span><span class="${p.bw >= p.aw ? "lead" : ""}">${esc(p.b)}</span></div>
            <div class="h2h-bar" role="img" aria-label="${esc(p.a)} ${p.aw}, ${esc(p.b)} ${p.bw}"><span style="width:${(p.aw / n) * 100}%"></span></div>
          </div>`;
            })
            .join("")}
      </div>
      <p class="note">Kto był wyżej w grach, w których obaj grali (przy 3+ graczach liczy się miejsce).</p>
    </section>`
            : ""
    }

    <section class="card">
      <h3>🏢 Korporacje</h3>
      ${corpTable(corps, { emptyNote: "Żadna gra nie ma zapisanej korporacji." })}
      ${
          unplayed.length
              ? `<details class="more"><summary>Jeszcze nie grane (${unplayed.length})</summary><p class="muted small">${unplayed.map((c) => esc(corpLabel(c))).join(" · ")}</p></details>`
              : ""
      }
    </section>

    <section class="card">
      <h3>🗺️ Mapy</h3>
      <div class="bars">
        ${mapRows
            .map(
                (m) => `
          <div class="bar ${m.count ? "" : "is-empty"}">
            <span class="bar-label">${esc(mapLabel(m.name))}</span>
            <span class="bar-track"><span style="width:${m.share}%"></span></span>
            <span class="bar-val">${m.count} · ${fmt(m.share, 0)}%${m.gens ? ` · ${fmt(m.gens)} pok.` : ""}</span>
          </div>`,
            )
            .join("")}
      </div>
    </section>`;
}

// ---------- karta gracza ----------
function openPlayer(name) {
    const mine = entries().filter((e) => e.player === name);
    if (!mine.length) return;
    const s = summarize(mine);
    const corps = corpRowsFor(mine);
    const favourite = corps[0];
    const bestCorp = [...corps].sort(
        (a, b) => b.rate - a.rate || b.games - a.games || (b.avg || 0) - (a.avg || 0),
    )[0];
    const partsTotal = PARTS.reduce((acc, p) => acc + (s.parts[p.key] || 0), 0);

    const mapStats = [...new Set(mine.map((e) => e.game.map).filter(Boolean))]
        .map((m) => ({ name: m, ...summarize(mine.filter((e) => e.game.map === m)) }))
        .sort((a, b) => b.games - a.games);

    const recent = mine
        .slice()
        .sort((a, b) => b.game.game_number - a.game.game_number)
        .slice(0, 6);

    // forma: ostatnie 10 gier od najstarszej
    const form = mine
        .slice()
        .sort((a, b) => b.game.game_number - a.game.game_number)
        .slice(0, 10)
        .reverse();

    $("#player-title").textContent = name;
    $("#player-body").innerHTML = `
      <div class="kpi-row kpi-5">
        <div class="kpi"><b>${s.games}</b><span>gry</span></div>
        <div class="kpi"><b>${s.wins}</b><span>wygrane</span></div>
        <div class="kpi"><b class="${wrClass(s.rate)}">${pct(s.rate)}</b><span>winratio</span></div>
        <div class="kpi"><b>${fmt(s.avg)}</b><span>śr. pkt</span></div>
        <div class="kpi"><b>${s.best ?? "–"}</b><span>rekord</span></div>
      </div>

      <div class="form-strip" aria-label="Ostatnie gry: W wygrana, P przegrana">
        <span class="muted small">Forma</span>
        ${form.map((e) => `<span class="dot ${e.win ? "w" : "l"}" title="#${e.game.game_number}">${e.win ? "W" : "P"}</span>`).join("")}
      </div>

      ${
          corps.length
              ? `<div class="highlights">
          <div><small>Najczęściej gra</small><b>${esc(corpLabel(favourite.name))}</b><span>${favourite.games}× · ${pct(favourite.rate)} wygr.</span></div>
          <div><small>Najlepiej idzie</small><b>${esc(corpLabel(bestCorp.name))}</b><span>${bestCorp.wins}/${bestCorp.games} wygr. · śr. ${fmt(bestCorp.avg)} pkt</span></div>
        </div>`
              : ""
      }

      ${
          s.detailedCount
              ? `<h4 class="sub">Skąd punkty (średnio na grę)</h4>
        <div class="stack" role="img" aria-label="Średni rozkład punktów">
          ${PARTS.map((p, i) => `<span class="seg seg-${i}" style="flex:${s.parts[p.key] || 0}"></span>`).join("")}
        </div>
        <div class="stack-legend">
          ${PARTS.map(
              (p, i) =>
                  `<span><i class="seg-${i}"></i>${p.label} <b>${fmt(s.parts[p.key])}</b> <small>${fmt(partsTotal ? ((s.parts[p.key] || 0) / partsTotal) * 100 : 0, 0)}%</small></span>`,
          ).join("")}
        </div>`
              : ""
      }

      <h4 class="sub">Korporacje</h4>
      ${corpTable(corps, { emptyNote: "Brak gier z zapisaną korporacją." })}

      ${
          mapStats.length
              ? `<h4 class="sub">Mapy</h4>
        <div class="tbl tbl-map">
          <div class="tr th"><span>Mapa</span><span>Gry</span><span>Wygr.</span><span>Win %</span><span>Śr. pkt</span></div>
          ${mapStats
              .map(
                  (m) => `<div class="tr"><span class="name">${esc(mapLabel(m.name))}</span><span>${m.games}</span><span>${m.wins}</span><span><b class="${wrClass(m.rate)}">${pct(m.rate)}</b></span><span>${fmt(m.avg)}</span></div>`,
              )
              .join("")}
        </div>`
              : ""
      }

      <h4 class="sub">Ostatnie gry</h4>
      <div class="recent">
        ${recent
            .map(
                (e) => `
          <div class="${e.win ? "is-win" : ""}">
            <span>#${e.game.game_number}${e.corp ? ` · ${esc(corpLabel(e.corp))}` : ""}</span>
            <b>${e.win ? "★ " : ""}${e.detailed || e.total ? `${e.total} pkt` : "–"}</b>
          </div>`,
            )
            .join("")}
      </div>`;
    openSheet("#player-sheet");
}

// ---------- arkusze (modale) ----------
let lastFocus = null;
function openSheet(sel) {
    lastFocus = document.activeElement;
    const sheet = $(sel);
    sheet.hidden = false;
    document.documentElement.classList.add("sheet-open");
    requestAnimationFrame(() => sheet.classList.add("is-open"));
    $(".sheet-body", sheet).scrollTop = 0;
}
function closeSheet(sheet) {
    if (!sheet || sheet.hidden) return;
    sheet.classList.remove("is-open");
    setTimeout(() => {
        sheet.hidden = true;
        if (!$$(".sheet").some((s) => !s.hidden)) document.documentElement.classList.remove("sheet-open");
    }, 220);
    lastFocus?.focus?.({ preventScroll: true });
}

// ---------- formularz ----------
function corpOptions(selected = "") {
    const list = [...new Set([...corporations, ...(selected ? [selected] : [])])].sort((a, b) =>
        a.localeCompare(b, "pl"),
    );
    return (
        `<option value="">Wybierz…</option>` +
        list.map((c) => `<option value="${esc(c)}" ${c === selected ? "selected" : ""}>${esc(corpLabel(c))}</option>`).join("")
    );
}
function playerOptions(selected = "") {
    const list = [...new Set([...knownPlayers, ...(selected ? [selected] : [])])].sort((a, b) =>
        a.localeCompare(b, "pl"),
    );
    return (
        `<option value="">Wybierz…</option>` +
        list.map((p) => `<option value="${esc(p)}" ${p === selected ? "selected" : ""}>${esc(p)}</option>`).join("") +
        `<option value="__new__">＋ Nowy gracz…</option>`
    );
}

function playerBlock(s = {}) {
    const div = document.createElement("fieldset");
    div.className = "pblock";
    div.innerHTML = `
      <legend class="sr-only">Gracz</legend>
      <div class="pblock-head">
        <span class="pblock-num"></span>
        <span class="pblock-total" aria-live="polite"><b>0</b> pkt</span>
        <button type="button" class="icon-btn icon-btn-sm" data-remove aria-label="Usuń gracza z gry">✕</button>
      </div>
      <div class="form-grid">
        <label class="field"><span>Gracz</span><select class="input f-player">${playerOptions(s.player)}</select></label>
        <label class="field"><span>Korporacja</span><select class="input f-corp">${corpOptions(s.corp)}</select></label>
      </div>
      <div class="parts-grid">
        ${PARTS.map(
            (p) => `
          <label class="field field-num"><span>${p.label}</span>
            <input class="input f-part" data-part="${p.key}" type="number" inputmode="numeric" min="0" value="${s[p.key] ?? p.def}" />
          </label>`,
        ).join("")}
      </div>
      <label class="field field-total"><span>Suma punktów</span>
        <input class="input f-total" type="number" inputmode="numeric" min="0" value="${s.total ?? ""}" placeholder="np. 98" />
      </label>`;
    return div;
}

function renumberBlocks() {
    const blocks = $$(".pblock");
    blocks.forEach((b, i) => {
        $(".pblock-num", b).textContent = `Gracz ${i + 1}`;
        $("[data-remove]", b).hidden = blocks.length <= 1;
    });
    $("#add-player-row").hidden = blocks.length >= MAX_PLAYERS;
}

const isScoreOnly = () => $("#f-score-only").checked;

function readBlocks() {
    const scoreOnly = isScoreOnly();
    return $$(".pblock").map((b) => {
        const row = {
            player: $(".f-player", b).value,
            corp: $(".f-corp", b).value,
        };
        PARTS.forEach((p) =>
            (row[p.key] = scoreOnly ? 0 : parseInt($(`[data-part="${p.key}"]`, b).value, 10) || 0),
        );
        row.total = scoreOnly
            ? parseInt($(".f-total", b).value, 10) || 0
            : PARTS.reduce((acc, p) => acc + row[p.key], 0);
        return row;
    });
}

function updateTotals() {
    const rows = readBlocks();
    $$(".pblock").forEach((b, i) => ($(".pblock-total b", b).textContent = rows[i].total));
    const named = rows.filter((r) => r.player);
    const best = Math.max(...named.map((r) => r.total));
    const tied = named.filter((r) => r.total === best);
    $$(".pblock").forEach((b, i) =>
        b.classList.toggle("is-leading", !!rows[i].player && rows[i].total === best && tied.length === 1),
    );
    const box = $("#tie-box");
    if (named.length > 1 && tied.length > 1) {
        if (!tied.some((r) => r.player === tieWinner)) tieWinner = "";
        box.hidden = false;
        $("#tie-options").innerHTML = tied
            .map(
                (r) =>
                    `<button type="button" class="chip ${r.player === tieWinner ? "is-on" : ""}" data-tie="${esc(r.player)}" aria-pressed="${r.player === tieWinner}">${esc(r.player)}</button>`,
            )
            .join("");
    } else {
        box.hidden = true;
        tieWinner = "";
    }
}

function openForm(game = null) {
    editingGame = game;
    tieWinner = "";
    showFormError("");
    const nextNumber = Math.max(0, ...games.map((g) => g.game_number || 0)) + 1;
    $("#form-title").textContent = game ? `Edycja gry #${game.game_number}` : `Nowa gra #${nextNumber}`;
    const box = $("#form-players");
    box.innerHTML = "";
    let rows;
    if (game) rows = game.scores;
    else {
        // domyślnie gracze z ostatniej gry
        const last = games[0];
        rows = last ? last.scores.map((s) => ({ player: s.player })) : [{}, {}];
    }
    rows.forEach((s) => box.appendChild(playerBlock(s)));
    renumberBlocks();

    $("#f-map").innerHTML = [...new Set([...maps, ...(game?.map ? [game.map] : [])])]
        .map((m) => `<option value="${esc(m)}" ${m === (game?.map || maps[0]) ? "selected" : ""}>${esc(mapLabel(m))}</option>`)
        .join("");
    $("#f-score-only").checked = !!game?.score_only;
    $("#game-form").classList.toggle("is-score-only", !!game?.score_only);
    $("#f-generations").value = game?.generations ?? "";
    $("#f-comment").value = game?.comment ?? "";
    $("#f-img").value = "";
    $("#f-img-current").textContent = game?.img_url ? "(jest – wybierz nowe, żeby podmienić)" : "";
    if (game && game.winner) tieWinner = game.winner;
    updateTotals();
    openSheet("#game-sheet");
}

function showFormError(msg) {
    const el = $("#form-error");
    el.textContent = msg;
    el.hidden = !msg;
    if (msg) el.scrollIntoView({ block: "nearest", behavior: "smooth" });
}

async function saveForm(ev) {
    ev.preventDefault();
    showFormError("");
    const rows = readBlocks();
    for (const [i, r] of rows.entries()) {
        if (!r.player) return showFormError(`Wybierz gracza nr ${i + 1}.`);
        if (!r.corp) return showFormError(`Wybierz korporację gracza ${r.player}.`);
    }
    if (new Set(rows.map((r) => r.player)).size !== rows.length)
        return showFormError("Ten sam gracz jest wybrany dwa razy.");
    if (new Set(rows.map((r) => r.corp)).size !== rows.length)
        return showFormError("Dwóch graczy nie może grać tą samą korporacją.");

    const best = Math.max(...rows.map((r) => r.total));
    const tied = rows.filter((r) => r.total === best);
    let winner = tied[0].player;
    if (tied.length > 1) {
        if (!tieWinner) return showFormError("Remis – zaznacz, kto wygrał (więcej M€).");
        winner = tieWinner;
    }

    const btn = $("#form-save");
    btn.disabled = true;
    btn.textContent = "Zapisywanie…";
    try {
        const fileInput = $("#f-img");
        let imgUrl = editingGame?.img_url || null;
        if (fileInput.files.length) {
            imgUrl = await addBoardImage(fileInput);
            if (!imgUrl) throw new Error("Nie udało się wysłać zdjęcia.");
        }
        const gens = parseInt($("#f-generations").value, 10);
        const body = {
            scores: rows,
            winner,
            map: $("#f-map").value || null,
            generations: Number.isFinite(gens) ? gens : null,
            comment: $("#f-comment").value.trim() || null,
            img_url: imgUrl,
        };
        let res;
        body.score_only = isScoreOnly();
        if (editingGame) {
            res = await fetch(`${SUPABASE_URL}/rest/v1/mars_games?id=eq.${editingGame.id}`, {
                method: "PATCH",
                headers: headers({ Prefer: "return=minimal" }),
                body: JSON.stringify(body),
            });
        } else {
            body.game_number = Math.max(0, ...games.map((g) => g.game_number || 0)) + 1;
            res = await fetch(`${SUPABASE_URL}/rest/v1/mars_games`, {
                method: "POST",
                headers: headers({ Prefer: "return=minimal" }),
                body: JSON.stringify(body),
            });
        }
        if (!res.ok) throw new Error((await res.text()) || res.statusText);
        closeSheet($("#game-sheet"));
        await refresh();
    } catch (err) {
        console.error("Błąd zapisu gry:", err);
        showFormError(err.message || "Nie udało się zapisać gry.");
    } finally {
        btn.disabled = false;
        btn.textContent = "Zapisz grę";
    }
}

async function deleteGame(id) {
    const g = games.find((x) => x.id === id);
    if (!g || !confirm(`Usunąć grę #${g.game_number}? Tej operacji nie można cofnąć.`)) return;
    const res = await fetch(`${SUPABASE_URL}/rest/v1/mars_games?id=eq.${id}`, {
        method: "DELETE",
        headers: headers(),
    });
    if (!res.ok) return alert("Nie udało się usunąć gry.");
    await refresh();
}

// ---------- widoki ----------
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

// ---------- zdarzenia ----------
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
    const player = t.closest("[data-player]");
    if (player) return openPlayer(player.dataset.player);

    const edit = t.closest("[data-edit]");
    if (edit) return openForm(games.find((g) => g.id === Number(edit.dataset.edit)));
    const del = t.closest("[data-delete]");
    if (del) return deleteGame(Number(del.dataset.delete));

    if (t.closest("#fab")) return openForm();
    if (t.closest("[data-close]")) return closeSheet(t.closest(".sheet"));

    if (t.closest("#add-player-row")) {
        $("#form-players").appendChild(playerBlock({}));
        renumberBlocks();
        updateTotals();
        return;
    }
    const rm = t.closest("[data-remove]");
    if (rm) {
        rm.closest(".pblock").remove();
        renumberBlocks();
        return updateTotals();
    }
    const tie = t.closest("[data-tie]");
    if (tie) {
        tieWinner = tie.dataset.tie;
        return updateTotals();
    }
});

document.addEventListener("input", (ev) => {
    if (ev.target.closest("#form-players")) updateTotals();
});

$("#f-score-only").addEventListener("change", (ev) => {
    $("#game-form").classList.toggle("is-score-only", ev.target.checked);
    updateTotals();
});

document.addEventListener("change", async (ev) => {
    const sel = ev.target.closest(".f-player");
    if (!sel || sel.value !== "__new__") return;
    const name = (prompt("Imię nowego gracza:") || "").trim();
    if (!name) {
        sel.value = "";
        return updateTotals();
    }
    try {
        await createPlayer(name);
        $$(".f-player").forEach((s) => {
            const keep = s === sel ? name : s.value;
            s.innerHTML = playerOptions(keep);
            s.value = keep;
        });
    } catch (err) {
        console.error(err);
        sel.value = "";
        showFormError("Nie udało się dodać gracza.");
    }
    updateTotals();
});

// iOS: wybór pola liczby zaznacza całą wartość – łatwiej nadpisać domyślne 0/20
document.addEventListener("focusin", (ev) => {
    if (ev.target.matches?.(".f-part")) setTimeout(() => ev.target.select(), 0);
});

document.addEventListener("keydown", (ev) => {
    if (ev.key === "Escape") $$(".sheet").forEach((s) => !s.hidden && closeSheet(s));
});

$("#game-form").addEventListener("submit", saveForm);

if (location.hash === "#statystyki") showTab("stats");
refresh();
