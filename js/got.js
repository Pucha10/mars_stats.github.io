// Gra o tron – partie, formularz, przydział rodów i statystyki (gra_o_tron.html)
// Tabela got_games: game_number, baratheon … targaryen (gracz | "Wasal" | "Nie uczestniczył"), winner, img_url, comment
const HOUSES = [
    { key: "baratheon", name: "Baratheon", icon: "👑" },
    { key: "lannister", name: "Lannister", icon: "🦁" },
    { key: "stark", name: "Stark", icon: "🐺" },
    { key: "greyjoy", name: "Greyjoy", icon: "🦑" },
    { key: "tyrell", name: "Tyrell", icon: "🌹" },
    { key: "martell", name: "Martell", icon: "☀️" },
    { key: "arryn", name: "Arryn", icon: "🦅" },
    { key: "targaryen", name: "Targaryen", icon: "🐉" },
];
const NONE = "Nie uczestniczył";
const VASSAL = "Wasal";
const FINISHED_PAGE = 12;
const isPlayer = (v) => v && v !== NONE && v !== VASSAL && v !== "-";

let games = [];
let knownPlayers = [];
let activeFilter = "";
let showAll = false;
let editing = null;
let formWinner = "";
let draftPicked = [];
let lastDraft = null;

// ---------- dane ----------
async function loadData() {
    const rows = await sbFetchAll("got_games?select=*&order=game_number.desc");
    games = rows.map((g) => {
        const seats = HOUSES.filter((h) => isPlayer(g[h.key])).map((h) => ({ house: h, player: g[h.key] }));
        return { ...g, seats, vassals: HOUSES.filter((h) => g[h.key] === VASSAL) };
    });
    const list = (await getPlayersList()) || [];
    const names = new Set(list.map((p) => p.Name).filter(Boolean));
    games.forEach((g) => g.seats.forEach((s) => names.add(s.player)));
    knownPlayers = [...names].sort((a, b) => a.localeCompare(b, "pl"));
}

async function refresh() {
    try {
        await loadData();
        renderAll();
    } catch (err) {
        console.error("Błąd wczytywania:", err);
        $("#games-box").innerHTML = '<div class="empty error">Nie udało się wczytać partii. Sprawdź połączenie i odśwież stronę.</div>';
    }
}

const chrono = (list) => [...list].sort((a, b) => a.game_number - b.game_number);
const houseOf = (key) => HOUSES.find((h) => h.key === key);

// ---------- statystyki ----------
function playerStats(name) {
    const mine = chrono(games.filter((g) => g.seats.some((s) => s.player === name)));
    const s = { name, games: mine.length, wins: 0, expected: 0, streak: 0, byHouse: {}, bySize: {}, list: [] };
    let cur = 0;
    for (const g of mine) {
        const seat = g.seats.find((x) => x.player === name);
        const win = g.winner === name;
        s.wins += win ? 1 : 0;
        s.expected += 1 / g.seats.length;
        cur = win ? cur + 1 : 0;
        s.streak = Math.max(s.streak, cur);
        const hb = (s.byHouse[seat.house.key] ??= { games: 0, wins: 0 });
        hb.games++;
        if (win) hb.wins++;
        const size = g.seats.length;
        const sb = (s.bySize[size] ??= { games: 0, wins: 0 });
        sb.games++;
        if (win) sb.wins++;
        s.list.push({ g, house: seat.house, win });
    }
    s.rate = s.games ? (s.wins / s.games) * 100 : 0;
    s.expRate = s.games ? (s.expected / s.games) * 100 : 0;
    return s;
}

function allPlayerStats() {
    return [...new Set(games.flatMap((g) => g.seats.map((s) => s.player)))]
        .map(playerStats)
        .sort((a, b) => b.wins - a.wins || b.rate - a.rate || b.games - a.games);
}

function houseStats() {
    return HOUSES.map((h) => {
        const gs = games.filter((g) => isPlayer(g[h.key]));
        const wins = gs.filter((g) => g.winner === g[h.key]).length;
        const expected = gs.reduce((a, g) => a + 1 / g.seats.length, 0);
        const rate = gs.length ? (wins / gs.length) * 100 : 0;
        const expRate = gs.length ? (expected / gs.length) * 100 : 0;
        const champs = {};
        gs.forEach((g) => g.winner === g[h.key] && (champs[g.winner] = (champs[g.winner] || 0) + 1));
        const champ = Object.entries(champs).sort((a, b) => b[1] - a[1])[0];
        return { ...h, games: gs.length, wins, rate, expRate, delta: rate - expRate, champ, vassal: games.filter((g) => g[h.key] === VASSAL).length };
    }).sort((a, b) => b.rate - a.rate || b.games - a.games);
}

// W partiach, w których grali oboje: kto częściej wygrał
function headToHead(only = null) {
    const pairs = new Map();
    for (const g of games) {
        const ps = g.seats.map((s) => s.player);
        if (!ps.includes(g.winner)) continue;
        for (const other of ps) {
            if (other === g.winner) continue;
            const [a, b] = [g.winner, other].sort((x, y) => x.localeCompare(y, "pl"));
            if (only && a !== only && b !== only) continue;
            const key = `${a}\u0000${b}`;
            const p = pairs.get(key) ?? { a, b, aw: 0, bw: 0 };
            if (g.winner === a) p.aw++;
            else p.bw++;
            pairs.set(key, p);
        }
    }
    return [...pairs.values()].sort((x, y) => y.aw + y.bw - (x.aw + x.bw));
}

function records() {
    const out = [];
    const ps = allPlayerStats();
    const streak = ps.reduce((a, s) => (!a || s.streak > a.streak ? s : a), null);
    if (streak && streak.streak > 1) out.push({ ico: "⚡", label: "Najdłuższa seria zwycięstw", who: streak.name, where: "partie pod rząd", val: `${streak.streak}×` });
    // najdłuższa seria rodu
    let hs = null;
    HOUSES.forEach((h) => {
        let cur = 0;
        let best = 0;
        chrono(games).forEach((g) => {
            if (!isPlayer(g[h.key])) return;
            cur = g.winner === g[h.key] ? cur + 1 : 0;
            best = Math.max(best, cur);
        });
        if (!hs || best > hs.n) hs = { h, n: best };
    });
    if (hs && hs.n > 1) out.push({ ico: hs.h.icon, label: "Ród z najdłuższą serią", who: hs.h.name, where: "wygrane partie pod rząd", val: `${hs.n}×` });
    // najwięcej wygranych jednym rodem
    let mh = null;
    ps.forEach((s) =>
        Object.entries(s.byHouse).forEach(([k, v]) => {
            if (!mh || v.wins > mh.wins) mh = { who: s.name, h: houseOf(k), wins: v.wins };
        }),
    );
    if (mh && mh.wins) out.push({ ico: "🏰", label: "Specjalista od rodu", who: mh.who, where: `${mh.h.icon} ${mh.h.name}`, val: `${mh.wins}×` });
    // zwycięstwo przy największym stole
    const big = games.filter((g) => isPlayer(g.winner) && g.seats.some((s) => s.player === g.winner)).sort((a, b) => b.seats.length - a.seats.length || a.game_number - b.game_number)[0];
    if (big) out.push({ ico: "👥", label: "Najliczniejsza partia", who: `Partia #${big.game_number}`, where: `wygrał(a) ${big.winner}`, val: `${big.seats.length} graczy` });
    // przeciw oczekiwaniom
    const over = ps.filter((s) => s.games >= 3).sort((a, b) => b.rate - b.expRate - (a.rate - a.expRate))[0];
    if (over) out.push({ ico: "📈", label: "Najbardziej ponad normę", who: over.name, where: `wygrywa ${pct(over.rate)}, z losu wychodzi ${pct(over.expRate)}`, val: `${over.rate - over.expRate >= 0 ? "+" : "−"}${fmt(Math.abs(over.rate - over.expRate), 0)} pp` });
    return out;
}

// ---------- render: nagłówek i partie ----------
function renderHero() {
    const rows = allPlayerStats();
    $("#hero-summary").innerHTML = games.length
        ? `<div class="hero-count"><b>${games.length}</b> ${plural(games.length, "partia", "partie", "partii")} rozegranych</div>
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
        : '<div class="hero-count">Jeszcze żadnej partii – dodaj pierwszą!</div>';
}

function renderFilter() {
    const players = [...new Set(games.flatMap((g) => g.seats.map((s) => s.player)))].sort((a, b) => a.localeCompare(b, "pl"));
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

function gameCard(g) {
    const winSeat = g.seats.find((s) => s.player === g.winner);
    const chips = HOUSES.map((h) => {
        const v = g[h.key];
        const cls = isPlayer(v) ? (v === g.winner ? "is-win" : "") : v === VASSAL ? "is-vassal" : "is-empty";
        const label = isPlayer(v) ? esc(v) : v === VASSAL ? "Wasal" : "–";
        return `<div class="hchip h-${h.key} ${cls}"><small>${h.icon} ${h.name}</small><b>${label}${v === g.winner && isPlayer(v) ? " 🏆" : ""}</b></div>`;
    }).join("");
    const meta = [`${g.seats.length} ${plural(g.seats.length, "gracz", "graczy", "graczy")}`, g.vassals.length ? `${g.vassals.length} ${plural(g.vassals.length, "wasal", "wasali", "wasali")}` : "", g.created_at ? dateLabel(g.created_at) : ""]
        .filter(Boolean)
        .join(" · ");
    return `
      <article class="ggame" data-id="${g.id}">
        <div class="ggame-top"><span class="ggame-num">#${g.game_number}</span><span class="ggame-meta">${esc(meta)}</span></div>
        <div class="crown"><span class="crown-ico" aria-hidden="true">${winSeat ? winSeat.house.icon : "👑"}</span><div><small>Żelazny Tron</small><b>${esc(g.winner || "–")}</b>${winSeat ? ` <em>· ${winSeat.house.name}</em>` : ""}</div></div>
        <div class="houses">${chips}</div>
        ${g.comment ? `<p class="comment">„${esc(g.comment)}”</p>` : ""}
        <div class="ggame-actions">
          ${g.img_url ? `<a class="btn btn-ghost btn-sm" href="${esc(g.img_url)}" target="_blank" rel="noopener">🖼️ Zdjęcie</a>` : ""}
          <span class="spacer"></span>
          <button type="button" class="btn btn-ghost btn-sm" data-edit="${g.id}">Edytuj</button>
          <button type="button" class="btn btn-danger btn-sm" data-delete="${g.id}">Usuń</button>
        </div>
      </article>`;
}

function renderGames() {
    const box = $("#games-box");
    const list = activeFilter ? games.filter((g) => g.seats.some((s) => s.player === activeFilter)) : games;
    if (!list.length) {
        box.innerHTML = games.length ? '<div class="empty">Brak partii z tym graczem.</div>' : '<div class="empty">Brak partii. Kliknij „Nowa partia”, aby dodać pierwszą!</div>';
        return;
    }
    const shown = showAll ? list : list.slice(0, FINISHED_PAGE);
    box.innerHTML = `<div class="rgames">${shown.map(gameCard).join("")}</div>${list.length > shown.length ? `<button type="button" id="show-more" class="btn btn-ghost btn-block more-btn">Pokaż wszystkie (${list.length})</button>` : ""}`;
}

// ---------- render: statystyki ----------
const deltaHtml = (d) => `<span class="delta ${d >= 3 ? "pos" : d <= -3 ? "neg" : "muted"}">${d >= 0 ? "+" : "−"}${fmt(Math.abs(d), 0)}</span>`;

function renderStats() {
    const box = $("#view-stats");
    if (!games.length) {
        box.innerHTML = '<div class="empty">Statystyki pojawią się po pierwszej partii.</div>';
        return;
    }
    const players = allPlayerStats();
    const houses = houseStats();
    const avgSeats = games.reduce((a, g) => a + g.seats.length, 0) / games.length;
    const bestHouse = houses.filter((h) => h.games >= 3).sort((a, b) => b.rate - a.rate)[0] || houses[0];
    const h2h = headToHead();
    box.innerHTML = `
    <div class="kpi-row">
      <div class="kpi"><b>${games.length}</b><span>${plural(games.length, "partia", "partie", "partii")}</span></div>
      <div class="kpi"><b>${fmt(avgSeats)}</b><span>śr. graczy przy stole</span></div>
      <div class="kpi"><b>${esc(players[0]?.name || "–")}</b><span>najwięcej tronów (${players[0]?.wins || 0})</span></div>
      <div class="kpi"><b>${bestHouse.icon} ${esc(bestHouse.name)}</b><span>najskuteczniejszy ród</span></div>
    </div>

    <section class="card">
      <h3>🛡️ Rody</h3>
      <div class="tbl tbl-house" role="table">
        <div class="tr th" role="row"><span>Ród</span><span>Gry</span><span>Wygr.</span><span>Win %</span><span>vs los</span></div>
        ${houses
            .map(
                (h) => `
          <div class="tr hrowc h-${h.key}" role="row" style="${h.games ? "" : "opacity:.45"}">
            <span class="name hname">${h.icon} ${esc(h.name)}</span>
            <span>${h.games}</span><span>${h.wins}</span>
            <span><b class="${wrClass(h.rate, h.expRate + 5)}">${pct(h.rate)}</b></span>
            <span>${h.games ? deltaHtml(h.delta) : "–"}</span>
          </div>`,
            )
            .join("")}
      </div>
      <p class="note">„vs los” – o ile punktów procentowych ród wygrywa częściej (+) lub rzadziej (−), niż wynikałoby z liczby graczy przy stole.</p>
      <h4 class="sub" style="margin-top:16px">👑 Mistrzowie rodów</h4>
      <div class="tbl" style="margin-top:10px">
        ${houses
            .filter((h) => h.champ)
            .map(
                (h) => `<div class="tr hrowc h-${h.key}" style="grid-template-columns:minmax(0,1fr) auto"><span class="name hname">${h.icon} ${esc(h.name)} · ${esc(h.champ[0])}</span><span><b>${h.champ[1]}×</b></span></div>`,
            )
            .join("")}
      </div>
    </section>

    <section class="card">
      <h3>🏆 Gracze</h3>
      <div class="tbl tbl-rank" role="table">
        <div class="tr th" role="row"><span>Gracz</span><span>Gry</span><span>Wygr.</span><span>Win %</span><span>vs los</span><span class="hide-xs">Seria</span></div>
        ${players
            .map(
                (s) => `
          <div class="tr is-link" role="row" data-player="${esc(s.name)}" tabindex="0">
            <span class="name">${esc(s.name)}</span><span>${s.games}</span><span>${s.wins}</span>
            <span><b class="${wrClass(s.rate, s.expRate + 5)}">${pct(s.rate)}</b></span>
            <span>${deltaHtml(s.rate - s.expRate)}</span>
            <span class="hide-xs">${s.streak}</span>
          </div>`,
            )
            .join("")}
      </div>
      <p class="note">Dotknij gracza, żeby zobaczyć jego rody i formę.</p>
    </section>

    <section class="card"><h3>🏅 Rekordy</h3><div class="records">${records()
        .map(
            (r) => `<div class="record"><span class="record-ico" aria-hidden="true">${r.ico}</span><span class="record-txt"><small>${esc(r.label)}</small><span>${esc(r.who)}</span><em>${esc(r.where)}</em></span><span class="record-val">${esc(r.val)}</span></div>`,
        )
        .join("")}</div></section>

    ${
        h2h.length
            ? `<section class="card"><h3>⚔️ Pojedynki</h3><div class="h2h-list">${h2h
                  .slice(0, 8)
                  .map((p) => {
                      const n = p.aw + p.bw;
                      return `<div class="h2h"><div class="h2h-names"><span class="${p.aw >= p.bw ? "lead" : ""}">${esc(p.a)}</span><span class="h2h-score"><b>${p.aw}</b> : <b>${p.bw}</b></span><span class="${p.bw >= p.aw ? "lead" : ""}">${esc(p.b)}</span></div><div class="h2h-bar"><span style="width:${(p.aw / n) * 100}%"></span></div></div>`;
                  })
                  .join("")}</div><p class="note">Ile razy jedno z pary zdobyło tron, gdy grali razem.</p></section>`
            : ""
    }`;
}

// ---------- karta gracza ----------
function openPlayer(name) {
    const s = playerStats(name);
    const rows = HOUSES.map((h) => ({ h, ...(s.byHouse[h.key] || { games: 0, wins: 0 }) })).sort((a, b) => b.games - a.games || b.wins - a.wins);
    const played = rows.filter((r) => r.games);
    const fav = played[0];
    const best = [...played].sort((a, b) => b.wins / b.games - a.wins / a.games || b.games - a.games)[0];
    const minGames = Math.min(...rows.map((r) => r.games));
    const next = rows.filter((r) => r.games === minGames);
    const others = headToHead(name).map((p) => (p.a === name ? { opp: p.b, w: p.aw, l: p.bw } : { opp: p.a, w: p.bw, l: p.aw }));
    const sizes = Object.keys(s.bySize).map(Number).sort((a, b) => a - b);
    const line = (label, val) => `<div class="tr" style="grid-template-columns:1fr auto"><span class="name">${label}</span><span>${val}</span></div>`;

    $("#player-title").textContent = name;
    $("#player-body").innerHTML = `
      <div class="kpi-row kpi-5">
        <div class="kpi"><b>${s.games}</b><span>partie</span></div>
        <div class="kpi"><b>${s.wins}</b><span>trony</span></div>
        <div class="kpi"><b class="${wrClass(s.rate, s.expRate + 5)}">${pct(s.rate)}</b><span>winratio</span></div>
        <div class="kpi"><b>${pct(s.expRate)}</b><span>wynikałoby z losu</span></div>
        <div class="kpi"><b>${s.streak}</b><span>najdłuższa seria</span></div>
      </div>
      ${
          s.list.length
              ? `<div class="form-strip" aria-label="Ostatnie partie: W wygrana, P przegrana"><span class="muted small">Forma</span>${s.list
                    .slice(-10)
                    .map((x) => `<span class="dot ${x.win ? "w" : "l"}" title="#${x.g.game_number} ${x.house.name}">${x.win ? "W" : "P"}</span>`)
                    .join("")}</div>`
              : ""
      }
      ${
          fav
              ? `<div class="highlights">
          <div><small>Najczęściej gra</small><b>${fav.h.icon} ${fav.h.name}</b><span>${fav.games}× · ${fav.wins} ${plural(fav.wins, "tron", "trony", "tronów")}</span></div>
          <div><small>Najlepiej idzie</small><b>${best.h.icon} ${best.h.name}</b><span>${best.wins}/${best.games} wygr. · ${pct((best.wins / best.games) * 100)}</span></div>
        </div>`
              : ""
      }
      <h4 class="sub">Rody</h4>
      <div class="tbl tbl-house-p">
        <div class="tr th"><span>Ród</span><span>Gry</span><span>Wygr.</span><span>Win %</span></div>
        ${rows
            .map(
                (r) => `<div class="tr hrowc h-${r.h.key}" style="${r.games ? "" : "opacity:.4"}"><span class="name hname">${r.h.icon} ${r.h.name}</span><span>${r.games}</span><span>${r.wins}</span><span>${r.games ? `<b class="${wrClass((r.wins / r.games) * 100, 30)}">${pct((r.wins / r.games) * 100)}</b>` : "–"}</span></div>`,
            )
            .join("")}
      </div>
      <h4 class="sub">Przy losowaniu dostanie najpewniej</h4>
      <div class="toplay">${next.map((r) => `<span class="h-${r.h.key}">${r.h.icon} ${r.h.name}</span>`).join("")}</div>
      ${sizes.length > 1 ? `<h4 class="sub">Wg liczby graczy</h4><div class="tbl">${sizes.map((n) => line(`${n} graczy`, `<b>${s.bySize[n].wins}</b> / ${s.bySize[n].games} · ${pct((s.bySize[n].wins / s.bySize[n].games) * 100)}`)).join("")}</div>` : ""}
      ${others.length ? `<h4 class="sub">Pojedynki</h4><div class="tbl">${others.map((o) => line(`vs ${esc(o.opp)}`, `<b class="${o.w > o.l ? "pos" : o.w < o.l ? "neg" : ""}">${o.w} : ${o.l}</b>`)).join("")}</div>` : ""}
      ${
          s.list.length
              ? `<h4 class="sub">Ostatnie partie</h4><div class="recent">${s.list
                    .slice(-6)
                    .reverse()
                    .map((x) => `<div class="${x.win ? "is-win" : ""}"><span>#${x.g.game_number} · ${x.house.icon} ${x.house.name} · ${x.g.seats.length} graczy</span><b>${x.win ? "👑 tron" : "–"}</b></div>`)
                    .join("")}</div>`
              : ""
      }`;
    openSheet("#player-sheet");
}

// ---------- formularz partii ----------
function houseOptions(selected) {
    const list = [...new Set([...knownPlayers, ...(isPlayer(selected) ? [selected] : [])])];
    return (
        `<option value="${NONE}" ${!selected || selected === NONE ? "selected" : ""}>— nie grał —</option>` +
        `<option value="${VASSAL}" ${selected === VASSAL ? "selected" : ""}>🛡️ Wasal</option>` +
        list.map((p) => `<option value="${esc(p)}" ${p === selected ? "selected" : ""}>${esc(p)}</option>`).join("") +
        `<option value="__new__">＋ Nowy gracz…</option>`
    );
}

function readSeats() {
    return Object.fromEntries($$(".hrow").map((r) => [r.dataset.house, $(".input", r).value]));
}

function renderWinnerChips() {
    const seats = readSeats();
    const players = [...new Set(Object.values(seats).filter(isPlayer))];
    if (!players.includes(formWinner)) formWinner = "";
    $$(".hrow").forEach((r) => r.classList.toggle("is-off", !isPlayer($(".input", r).value)));
    $("#winner-chips").innerHTML = players.length
        ? players
              .map((p) => {
                  const h = houseOf(Object.keys(seats).find((k) => seats[k] === p));
                  return `<button type="button" class="chip ${p === formWinner ? "is-on" : ""}" data-winner="${esc(p)}" aria-pressed="${p === formWinner}">${h.icon} ${esc(p)}</button>`;
              })
              .join("")
        : '<span class="muted small">Najpierw przypisz graczy do rodów.</span>';
}

function openForm(game = null, preset = null) {
    editing = game;
    formWinner = game?.winner || "";
    $("#form-title").textContent = game ? `Edycja partii #${game.game_number}` : `Nowa partia #${Math.max(0, ...games.map((g) => g.game_number || 0)) + 1}`;
    $("#house-rows").innerHTML = HOUSES.map((h) => {
        const val = game ? game[h.key] : preset?.[h.key] || NONE;
        return `<label class="hrow h-${h.key}" data-house="${h.key}"><span class="hrow-name">${h.icon} ${h.name}</span><select class="input">${houseOptions(val)}</select></label>`;
    }).join("");
    $("#f-comment").value = game?.comment || "";
    $("#f-img").value = "";
    $("#f-img-current").textContent = game?.img_url ? "(jest – wybierz nowe, żeby podmienić)" : "";
    $("#form-error").hidden = true;
    renderWinnerChips();
    openSheet("#game-sheet");
}

async function createPlayer(name) {
    const res = await fetch(`${SUPABASE_URL}/rest/v1/Players`, { method: "POST", headers: sbHeaders({ Prefer: "return=minimal" }), body: JSON.stringify({ Name: name }) });
    if (!res.ok && res.status !== 409) throw new Error((await res.text()) || res.statusText);
    if (!knownPlayers.includes(name)) knownPlayers = [...knownPlayers, name].sort((a, b) => a.localeCompare(b, "pl"));
}

async function saveForm(ev) {
    ev.preventDefault();
    const err = $("#form-error");
    const show = (m) => {
        err.textContent = m;
        err.hidden = false;
        err.scrollIntoView({ block: "nearest", behavior: "smooth" });
    };
    const seats = readSeats();
    const players = Object.values(seats).filter(isPlayer);
    if (players.length < 3) return show("Przypisz co najmniej 3 graczy do rodów.");
    const dup = players.find((p, i) => players.indexOf(p) !== i);
    if (dup) return show(`${dup} jest przypisany(-a) do dwóch rodów.`);
    if (!formWinner) return show("Zaznacz, kto wygrał.");
    const btn = $("#form-save");
    btn.disabled = true;
    btn.textContent = "Zapisywanie…";
    try {
        let img = editing?.img_url || null;
        if ($("#f-img").files.length) {
            img = await addBoardImage($("#f-img"));
            if (!img) throw new Error("Nie udało się wysłać zdjęcia.");
        }
        const body = { ...seats, winner: formWinner, img_url: img, comment: $("#f-comment").value.trim() };
        let res;
        if (editing) {
            res = await fetch(`${SUPABASE_URL}/rest/v1/got_games?id=eq.${editing.id}`, { method: "PATCH", headers: sbHeaders({ Prefer: "return=minimal" }), body: JSON.stringify(body) });
        } else {
            body.game_number = Math.max(0, ...games.map((g) => g.game_number || 0)) + 1;
            res = await fetch(`${SUPABASE_URL}/rest/v1/got_games`, { method: "POST", headers: sbHeaders({ Prefer: "return=minimal" }), body: JSON.stringify(body) });
        }
        if (!res.ok) throw new Error((await res.text()) || res.statusText);
        closeSheet($("#game-sheet"));
        await refresh();
    } catch (e) {
        console.error(e);
        show(e.message || "Nie udało się zapisać partii.");
    } finally {
        btn.disabled = false;
        btn.textContent = "Zapisz partię";
    }
}

async function deleteGame(id) {
    const g = games.find((x) => x.id === id);
    if (!g || !confirm(`Usunąć partię #${g.game_number}?`)) return;
    const res = await fetch(`${SUPABASE_URL}/rest/v1/got_games?id=eq.${id}`, { method: "DELETE", headers: sbHeaders() });
    if (!res.ok) return alert("Nie udało się usunąć partii.");
    await refresh();
}

// ---------- przydział rodów (ten sam algorytm co dotąd) ----------
function renderDraftPick() {
    $("#draft-pick").innerHTML =
        knownPlayers.map((p) => `<button type="button" class="chip ${draftPicked.includes(p) ? "is-on" : ""}" data-draft="${esc(p)}" aria-pressed="${draftPicked.includes(p)}">${esc(p)}</button>`).join("") +
        `<button type="button" class="chip" data-draft-new>＋ Nowy gracz</button>`;
    $("#draft-run").textContent = `🎲 Wylosuj rody${draftPicked.length ? ` (${draftPicked.length})` : ""}`;
}

function runDraft() {
    const err = $("#draft-error");
    err.hidden = true;
    const selected = draftPicked;
    if (selected.length < 3 || selected.length > 8) {
        err.textContent = selected.length < 3 ? "Wybierz przynajmniej 3 graczy." : "Maksymalnie 8 graczy.";
        err.hidden = false;
        return;
    }
    // 1. historia: ile razy gracz grał danym rodem
    const playCounts = {};
    selected.forEach((p) => {
        playCounts[p] = {};
        HOUSES.forEach((h) => (playCounts[p][h.key] = 0));
    });
    games.forEach((g) =>
        HOUSES.forEach((h) => {
            const p = g[h.key];
            if (p && playCounts[p] && playCounts[p][h.key] !== undefined) playCounts[p][h.key]++;
        }),
    );
    // 2. koszt z cyklem (po zagraniu wszystkimi rodami koszt wraca do 0)
    const costs = {};
    selected.forEach((p) => {
        const min = Math.min(...HOUSES.map((h) => playCounts[p][h.key]));
        costs[p] = {};
        HOUSES.forEach((h) => (costs[p][h.key] = playCounts[p][h.key] - min));
    });
    // 3. przeszukiwanie z nawrotami: min. maksymalny koszt, potem suma; remisy losowo
    let best = [];
    let bestMax = Infinity;
    let bestSum = Infinity;
    const sp = [...selected].sort(() => Math.random() - 0.5);
    const sh = [...HOUSES].sort(() => Math.random() - 0.5);
    function solve(i, assign, curMax, curSum, used) {
        if (curMax > bestMax || (curMax === bestMax && curSum > bestSum)) return;
        if (i === sp.length) {
            if (curMax < bestMax || (curMax === bestMax && curSum < bestSum)) {
                bestMax = curMax;
                bestSum = curSum;
                best = [{ ...assign }];
            } else best.push({ ...assign });
            return;
        }
        const player = sp[i];
        const avail = sh.filter((h) => !used.has(h.key)).sort((a, b) => costs[player][a.key] - costs[player][b.key] || Math.random() - 0.5);
        for (const h of avail) {
            const c = costs[player][h.key];
            used.add(h.key);
            assign[player] = h;
            solve(i + 1, assign, Math.max(curMax, c), curSum + c, used);
            used.delete(h.key);
            delete assign[player];
        }
    }
    solve(0, {}, 0, 0, new Set());
    if (!best.length) return;
    lastDraft = best[Math.floor(Math.random() * best.length)];
    $("#draft-grid").innerHTML = HOUSES.map((h) => {
        const p = Object.keys(lastDraft).find((x) => lastDraft[x].key === h.key);
        if (!p) return "";
        const plays = playCounts[p][h.key];
        const rep = costs[p][h.key] > 0;
        return `<div class="draft-item h-${h.key}"><small>${h.icon} ${h.name}</small><b>${esc(p)}</b><span class="${rep ? "rep" : ""}">${plays === 0 ? "⭐ pierwszy raz tym rodem" : `grał(a) ${plays}×`}</span></div>`;
    }).join("");
    $("#draft-result").hidden = false;
}

function applyDraft() {
    if (!lastDraft) return;
    const preset = Object.fromEntries(HOUSES.map((h) => [h.key, NONE]));
    Object.entries(lastDraft).forEach(([p, h]) => (preset[h.key] = p));
    closeSheet($("#draft-sheet"));
    setTimeout(() => openForm(null, preset), 240);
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
    const w = t.closest("[data-winner]");
    if (w) {
        formWinner = w.dataset.winner;
        return renderWinnerChips();
    }
    if (t.closest("#draft-btn")) {
        if (!draftPicked.length && games[0]) draftPicked = games[0].seats.map((s) => s.player);
        renderDraftPick();
        $("#draft-result").hidden = true;
        $("#draft-error").hidden = true;
        return openSheet("#draft-sheet");
    }
    const dp = t.closest("[data-draft]");
    if (dp) {
        const p = dp.dataset.draft;
        draftPicked = draftPicked.includes(p) ? draftPicked.filter((x) => x !== p) : [...draftPicked, p];
        $("#draft-result").hidden = true;
        return renderDraftPick();
    }
    if (t.closest("[data-draft-new]")) {
        const name = (prompt("Imię nowego gracza:") || "").trim();
        if (!name) return;
        try {
            await createPlayer(name);
            if (!draftPicked.includes(name)) draftPicked.push(name);
            renderDraftPick();
        } catch (e) {
            alert("Nie udało się dodać gracza.");
        }
        return;
    }
    if (t.closest("#draft-run") || t.closest("#draft-again")) return runDraft();
    if (t.closest("#draft-apply")) return applyDraft();
});

document.addEventListener("change", async (ev) => {
    const sel = ev.target.closest(".hrow .input");
    if (!sel) return;
    if (sel.value === "__new__") {
        const name = (prompt("Imię nowego gracza:") || "").trim();
        if (name) {
            try {
                await createPlayer(name);
            } catch (e) {
                alert("Nie udało się dodać gracza.");
            }
        }
        const keep = readSeats();
        if (name && knownPlayers.includes(name)) keep[sel.closest(".hrow").dataset.house] = name;
        else keep[sel.closest(".hrow").dataset.house] = NONE;
        $$(".hrow").forEach((r) => ($(".input", r).innerHTML = houseOptions(keep[r.dataset.house])));
    }
    $("#form-error").hidden = true;
    renderWinnerChips();
});
document.addEventListener("keydown", (ev) => {
    const row = ev.target.closest?.(".tr[data-player]");
    if (row && (ev.key === "Enter" || ev.key === " ")) {
        ev.preventDefault();
        openPlayer(row.dataset.player);
    }
});
$("#game-form").addEventListener("submit", saveForm);

const params = new URLSearchParams(location.search);
if (location.hash === "#statystyki") showTab("stats");
refresh().then(() => {
    const p = params.get("gracz");
    if (p && games.some((g) => g.seats.some((s) => s.player === p))) openPlayer(p);
});
