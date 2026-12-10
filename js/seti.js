// SETI – rozgrywki, formularz i statystyki (seti.html). Wymaga js/ui-core.js.
// Tabela seti_games: game_number, created_at, scores jsonb [{player, score, corp}], img_url, aliens text[]
// Zwycięzca = najwyższy wynik; przy remisie wygrana liczy się każdemu z remisujących.
const MAX_PLAYERS = 4;
const MAX_ALIENS = 2;
const ALIENS = [
    { key: "maskamici", name: "Maskamici" },
    { key: "egzercjanie", name: "Egzercjanie" },
    { key: "oumuamua", name: "'Oumuamua" },
    { key: "centaurianie", name: "Centaurianie" },
    { key: "anomalie", name: "Anomalie" },
    // dodatek
    { key: "arkos", name: "Arkos" },
    { key: "glifidzi", name: "Glifidzi" },
    { key: "ameba", name: "Ameba" },
];
const CORPS = [
    { key: "orbital_dynamics", name: "Orbital Dynamics" },
    { key: "fenwick", name: "Centrum Badawcze Fenwicka" },
    { key: "strato_kor", name: "Strato-Kor" },
    { key: "deep_sky_survey", name: "Deep Sky Survey" },
    { key: "systemy_turinga", name: "Systemy Turinga" },
    { key: "gs_kosmo", name: "G.S. Kosmo" },
    { key: "sentinet", name: "Sentinet" },
    { key: "sygnalink", name: "Sygnalink" },
    { key: "xenolab", name: "Xenolab" },
    { key: "instytut_planowania", name: "Instytut Planowania Przyszłości" },
    { key: "konsorcjum_helion", name: "Konsorcjum Helion" },
];
const alienName = (k) => ALIENS.find((a) => a.key === k)?.name ?? k;
const corpName = (k) => CORPS.find((c) => c.key === k)?.name ?? k;
const FINISHED_PAGE = 15;

let games = [];
let knownPlayers = [];
let activeFilter = "";
let showAll = false;
let editing = null;
let pickedAliens = [];

// ---------- dane ----------
async function loadData() {
    const rows = await sbFetchAll("seti_games?select=*&order=game_number.desc");
    games = rows.map((g) => {
        const scores = (Array.isArray(g.scores) ? g.scores : []).map((s) => ({ ...s, score: Number(s.score) || 0 }));
        const best = scores.length ? Math.max(...scores.map((s) => s.score)) : null;
        return { ...g, scores, best, aliens: g.aliens || [] };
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
        console.error("Błąd wczytywania gier SETI:", err);
        $("#games-list").innerHTML = '<div class="empty error">Nie udało się wczytać gier. Sprawdź połączenie i odśwież stronę.</div>';
    }
}

const ranked = (g) => [...g.scores].sort((a, b) => b.score - a.score);
const isWin = (g, s) => s.score === g.best;
const chrono = (list) => [...list].sort((a, b) => a.game_number - b.game_number);

function entries() {
    return games.flatMap((g) => g.scores.map((s) => ({ ...s, win: isWin(g, s), game: g })));
}

function summarize(list) {
    const n = list.length;
    const wins = list.filter((e) => e.win).length;
    return {
        games: n,
        wins,
        rate: n ? (wins / n) * 100 : 0,
        avg: n ? list.reduce((a, e) => a + e.score, 0) / n : null,
        best: n ? Math.max(...list.map((e) => e.score)) : null,
    };
}

function playerRows() {
    const all = entries();
    return [...new Set(all.map((e) => e.player))]
        .map((name) => ({ name, ...summarize(all.filter((e) => e.player === name)) }))
        .sort((a, b) => b.wins - a.wins || b.rate - a.rate || b.games - a.games);
}

function corpRows(list) {
    const withCorp = list.filter((e) => e.corp);
    return [...new Set(withCorp.map((e) => e.corp))]
        .map((key) => ({ key, name: corpName(key), ...summarize(withCorp.filter((e) => e.corp === key)) }))
        .sort((a, b) => b.games - a.games || b.rate - a.rate || (b.avg || 0) - (a.avg || 0));
}

function headToHead(only = null) {
    const pairs = new Map();
    for (const g of games) {
        const sc = g.scores;
        for (let i = 0; i < sc.length; i++)
            for (let j = i + 1; j < sc.length; j++) {
                if (sc[i].score === sc[j].score) continue;
                const [a, b] = [sc[i].player, sc[j].player].sort((x, y) => x.localeCompare(y, "pl"));
                if (only && a !== only && b !== only) continue;
                const key = `${a}\u0000${b}`;
                const p = pairs.get(key) ?? { a, b, aw: 0, bw: 0 };
                const higher = sc[i].score > sc[j].score ? sc[i].player : sc[j].player;
                if (higher === a) p.aw++;
                else p.bw++;
                pairs.set(key, p);
            }
    }
    return [...pairs.values()].sort((x, y) => y.aw + y.bw - (x.aw + x.bw));
}

// ---------- render: nagłówek i gry ----------
function renderHero() {
    const rows = playerRows();
    $("#hero-summary").innerHTML = games.length
        ? `<div class="hero-count"><b>${games.length}</b> ${plural(games.length, "gra", "gry", "gier")} rozegranych</div>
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

function gameCard(g) {
    const rows = ranked(g);
    const margin = rows.length > 1 ? rows[0].score - rows[1].score : null;
    const meta = [g.created_at ? `<span>${esc(dateLabel(g.created_at))}</span>` : "", margin != null ? `<span>${margin ? `przewaga ${margin} pkt` : "remis!"}</span>` : ""].join("");
    return `
    <details class="game" data-id="${g.id}">
      <summary>
        <div class="game-top"><span class="game-num">#${g.game_number}</span><span class="game-meta">${meta}</span><span class="game-chevron" aria-hidden="true"></span></div>
        ${g.aliens.length ? `<div class="aliens-tags">${g.aliens.map((a) => `<span class="alien-tag">👽 ${esc(alienName(a))}</span>`).join("")}</div>` : ""}
        <ol class="game-scores">
          ${rows
              .map(
                  (s) => `
            <li class="${isWin(g, s) ? "is-winner" : ""}">
              <span class="who"><span class="who-name">${isWin(g, s) ? '<span class="star" aria-label="zwycięzca">★</span>' : ""}${esc(s.player)}</span>${s.corp ? `<span class="who-corp">${esc(corpName(s.corp))}</span>` : ""}</span>
              <b class="pts">${s.score}</b>
            </li>`,
              )
              .join("")}
        </ol>
      </summary>
      <div class="game-detail">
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
function corpTable(rows, emptyNote) {
    if (!rows.length) return `<p class="muted small">${emptyNote}</p>`;
    return `
    <div class="tbl tbl-corp" role="table">
      <div class="tr th" role="row"><span>Korporacja</span><span>Gry</span><span>Wygr.</span><span>Win %</span><span>Śr. pkt</span><span class="hide-xs">Rekord</span></div>
      ${rows
          .map(
              (c) => `
        <div class="tr" role="row"><span class="name">${esc(c.name)}</span><span>${c.games}</span><span>${c.wins}</span><span><b class="${wrClass(c.rate, 40)}">${pct(c.rate)}</b></span><span>${fmt(c.avg)}</span><span class="hide-xs">${c.best ?? "–"}</span></div>`,
          )
          .join("")}
    </div>`;
}

function alienStats(list) {
    const withAliens = list.filter((e) => e.game.aliens.length);
    const gamesWith = new Set(withAliens.map((e) => e.game.id)).size;
    return ALIENS.map((a) => {
        const es = withAliens.filter((e) => e.game.aliens.includes(a.key));
        const n = new Set(es.map((e) => e.game.id)).size;
        return { ...a, count: n, share: gamesWith ? (n / gamesWith) * 100 : 0, ...summarize(es) };
    }).sort((a, b) => b.count - a.count);
}

function records() {
    const out = [];
    const all = entries();
    if (all.length) {
        const top = all.reduce((a, e) => (e.score > a.score ? e : a));
        out.push({ ico: "🚀", label: "Najwyższy wynik", who: top.player, where: `gra #${top.game.game_number}${top.corp ? ` · ${corpName(top.corp)}` : ""}`, val: `${top.score}` });
    }
    const multi = games.filter((g) => g.scores.length > 1);
    if (multi.length) {
        const margins = multi.map((g) => {
            const r = ranked(g);
            return { g, m: r[0].score - r[1].score, who: r[0].player };
        });
        const big = margins.reduce((a, x) => (x.m > a.m ? x : a));
        const close = margins.filter((x) => x.m > 0).reduce((a, x) => (!a || x.m < a.m ? x : a), null);
        out.push({ ico: "💫", label: "Największa przewaga", who: big.who, where: `gra #${big.g.game_number}`, val: `+${big.m}` });
        if (close) out.push({ ico: "🎯", label: "Najbardziej wyrównana gra", who: close.who, where: `gra #${close.g.game_number}`, val: `+${close.m}` });
        const draws = margins.filter((x) => x.m === 0).length;
        if (draws) out.push({ ico: "🤝", label: "Remisy na szczycie", who: `${draws} ${plural(draws, "gra", "gry", "gier")}`, where: "wygrana dla każdego z remisujących", val: `${draws}×` });
    }
    // seria wygranych
    let streak = null;
    playerRows().forEach((p) => {
        let cur = 0;
        let best = 0;
        chrono(games).forEach((g) => {
            const s = g.scores.find((x) => x.player === p.name);
            if (!s) return;
            cur = isWin(g, s) ? cur + 1 : 0;
            best = Math.max(best, cur);
        });
        if (!streak || best > streak.n) streak = { who: p.name, n: best };
    });
    if (streak && streak.n > 1) out.push({ ico: "⚡", label: "Najdłuższa seria wygranych", who: streak.who, where: "gry pod rząd", val: `${streak.n}×` });
    return out;
}

function renderStats() {
    const box = $("#view-stats");
    if (!games.length) {
        box.innerHTML = '<div class="empty">Statystyki pojawią się po pierwszej rozgrywce.</div>';
        return;
    }
    const all = entries();
    const players = playerRows();
    const corps = corpRows(all).sort((a, b) => b.rate - a.rate || b.games - a.games || (b.avg || 0) - (a.avg || 0));
    const unplayed = CORPS.filter((c) => !corps.some((r) => r.key === c.key));
    const aliens = alienStats(all);
    const gamesWithAliens = games.filter((g) => g.aliens.length).length;
    const avgAll = all.length ? all.reduce((a, e) => a + e.score, 0) / all.length : null;
    const winners = all.filter((e) => e.win);
    const avgWin = winners.length ? winners.reduce((a, e) => a + e.score, 0) / winners.length : null;
    const h2h = headToHead();
    const recs = records();

    box.innerHTML = `
    <div class="kpi-row">
      <div class="kpi"><b>${games.length}</b><span>${plural(games.length, "gra", "gry", "gier")}</span></div>
      <div class="kpi"><b>${fmt(avgAll)}</b><span>śr. wynik gracza</span></div>
      <div class="kpi"><b>${fmt(avgWin)}</b><span>śr. wynik zwycięzcy</span></div>
      <div class="kpi"><b>${recs[0]?.val ?? "–"}</b><span>rekord${recs[0] ? ` · ${esc(recs[0].who)}` : ""}</span></div>
    </div>

    <section class="card">
      <h3>👤 Gracze</h3>
      <div class="player-grid">${players
          .map(
              (p) => `
        <button type="button" class="pcard" data-player="${esc(p.name)}">
          <span class="pcard-head"><span>${esc(p.name)}</span><b class="${wrClass(p.rate, 40)}">${pct(p.rate)}</b></span>
          <span class="pcard-kpis"><span><small>Gry</small><b>${p.games}</b></span><span><small>Wygrane</small><b>${p.wins}</b></span><span><small>Śr. pkt</small><b>${fmt(p.avg)}</b></span><span><small>Rekord</small><b>${p.best ?? "–"}</b></span></span>
          <span class="pcard-more">Szczegóły, korporacje i kosmici ›</span>
        </button>`,
          )
          .join("")}</div>
      <p class="note">Winratio = wygrane / rozegrane gry. Przy remisie na pierwszym miejscu wygrana liczy się każdemu z remisujących.</p>
    </section>

    <section class="card">
      <h3>🏢 Korporacje</h3>
      ${corpTable(corps, "Żadna gra nie ma jeszcze zapisanych korporacji.")}
      ${unplayed.length ? `<details class="more"><summary>Jeszcze nie grane (${unplayed.length})</summary><p class="muted small">${unplayed.map((c) => esc(c.name)).join(" · ")}</p></details>` : ""}
    </section>

    <section class="card">
      <h3>👽 Kosmici</h3>
      ${
          gamesWithAliens
              ? `<div class="tbl" role="table">
          <div class="tr th" style="grid-template-columns:minmax(0,1fr) 44px 52px 60px"><span>Gatunek</span><span>Gry</span><span>% gier</span><span>Śr. pkt</span></div>
          ${aliens
              .map(
                  (a) => `<div class="tr" style="grid-template-columns:minmax(0,1fr) 44px 52px 60px;${a.count ? "" : "opacity:.45"}"><span class="name">👽 ${esc(a.name)}</span><span>${a.count}</span><span>${fmt(a.share, 0)}%</span><span>${a.count ? fmt(a.avg) : "–"}</span></div>`,
              )
              .join("")}
        </div>
        <p class="note">Liczone z ${gamesWithAliens} ${plural(gamesWithAliens, "gry", "gier", "gier")} z zaznaczonymi kosmitami (w każdej są 2 gatunki, więc procenty sumują się do ok. 200%). „Śr. pkt” – średni wynik graczy w grach z tym gatunkiem.</p>`
              : '<p class="muted small">Żadna gra nie ma jeszcze zaznaczonych kosmitów.</p>'
      }
    </section>

    ${recs.length ? `<section class="card"><h3>🏅 Rekordy</h3><div class="records">${recs.map((r) => `<div class="record"><span class="record-ico" aria-hidden="true">${r.ico}</span><span class="record-txt"><small>${esc(r.label)}</small><span>${esc(r.who)}</span><em>${esc(r.where)}</em></span><span class="record-val">${esc(r.val)}</span></div>`).join("")}</div></section>` : ""}

    ${
        h2h.length
            ? `<section class="card"><h3>⚔️ Pojedynki</h3><div class="h2h-list">${h2h
                  .slice(0, 8)
                  .map((p) => {
                      const n = p.aw + p.bw;
                      return `<div class="h2h"><div class="h2h-names"><span class="${p.aw >= p.bw ? "lead" : ""}">${esc(p.a)}</span><span class="h2h-score"><b>${p.aw}</b> : <b>${p.bw}</b></span><span class="${p.bw >= p.aw ? "lead" : ""}">${esc(p.b)}</span></div><div class="h2h-bar"><span style="width:${(p.aw / n) * 100}%"></span></div></div>`;
                  })
                  .join("")}</div><p class="note">Kto miał więcej punktów w grach, w których grali razem.</p></section>`
            : ""
    }`;
}

// ---------- karta gracza ----------
function openPlayer(name) {
    const mine = entries().filter((e) => e.player === name);
    if (!mine.length) return;
    const s = summarize(mine);
    const corps = corpRows(mine);
    const fav = corps[0];
    const best = [...corps].sort((a, b) => b.rate - a.rate || b.games - a.games || (b.avg || 0) - (a.avg || 0))[0];
    const noCorp = mine.filter((e) => !e.corp).length;
    const aliens = alienStats(mine).filter((a) => a.count);
    const byNum = (a, b) => b.game.game_number - a.game.game_number;
    const recent = [...mine].sort(byNum).slice(0, 6);
    const form = [...mine].sort(byNum).slice(0, 10).reverse();
    const others = headToHead(name).map((p) => (p.a === name ? { opp: p.b, w: p.aw, l: p.bw } : { opp: p.a, w: p.bw, l: p.aw }));
    const line = (label, val) => `<div class="tr" style="grid-template-columns:1fr auto"><span class="name">${label}</span><span>${val}</span></div>`;

    $("#player-title").textContent = name;
    $("#player-body").innerHTML = `
      <div class="kpi-row kpi-5">
        <div class="kpi"><b>${s.games}</b><span>gry</span></div>
        <div class="kpi"><b>${s.wins}</b><span>wygrane</span></div>
        <div class="kpi"><b class="${wrClass(s.rate, 40)}">${pct(s.rate)}</b><span>winratio</span></div>
        <div class="kpi"><b>${fmt(s.avg)}</b><span>śr. pkt</span></div>
        <div class="kpi"><b>${s.best}</b><span>rekord</span></div>
      </div>
      <div class="form-strip" aria-label="Ostatnie gry: W wygrana, P przegrana"><span class="muted small">Forma</span>${form.map((e) => `<span class="dot ${e.win ? "w" : "l"}" title="#${e.game.game_number}">${e.win ? "W" : "P"}</span>`).join("")}</div>
      ${
          corps.length
              ? `<div class="highlights">
          <div><small>Najczęściej gra</small><b>${esc(fav.name)}</b><span>${fav.games}× · ${pct(fav.rate)} wygr.</span></div>
          <div><small>Najlepiej idzie</small><b>${esc(best.name)}</b><span>${best.wins}/${best.games} wygr. · śr. ${fmt(best.avg)} pkt</span></div>
        </div>`
              : ""
      }
      <h4 class="sub">Korporacje</h4>
      ${corpTable(corps, "Brak gier z zapisaną korporacją.")}
      ${noCorp ? `<p class="note">${noCorp} ${plural(noCorp, "starsza gra nie ma", "starsze gry nie mają", "starszych gier nie ma")} zapisanej korporacji – liczą się tylko do sumy na górze.</p>` : ""}
      ${
          aliens.length
              ? `<h4 class="sub">Z kosmitami</h4><div class="tbl">
          <div class="tr th" style="grid-template-columns:minmax(0,1fr) 40px 56px 56px"><span>Gatunek</span><span>Gry</span><span>Win %</span><span>Śr. pkt</span></div>
          ${aliens.map((a) => `<div class="tr" style="grid-template-columns:minmax(0,1fr) 40px 56px 56px"><span class="name">👽 ${esc(a.name)}</span><span>${a.games}</span><span><b class="${wrClass(a.rate, 40)}">${pct(a.rate)}</b></span><span>${fmt(a.avg)}</span></div>`).join("")}
        </div>`
              : ""
      }
      ${others.length ? `<h4 class="sub">Pojedynki</h4><div class="tbl">${others.map((o) => line(`vs ${esc(o.opp)}`, `<b class="${o.w > o.l ? "pos" : o.w < o.l ? "neg" : ""}">${o.w} : ${o.l}</b>`)).join("")}</div>` : ""}
      <h4 class="sub">Ostatnie gry</h4>
      <div class="recent">${recent
          .map((e) => `<div class="${e.win ? "is-win" : ""}"><span>#${e.game.game_number}${e.corp ? ` · ${esc(corpName(e.corp))}` : ""}</span><b>${e.win ? "★ " : ""}${e.score} pkt</b></div>`)
          .join("")}</div>`;
    openSheet("#player-sheet");
}

// ---------- formularz ----------
function playerOptions(selected = "") {
    const list = [...new Set([...knownPlayers, ...(selected ? [selected] : [])])].sort((a, b) => a.localeCompare(b, "pl"));
    return `<option value="">Wybierz…</option>` + list.map((p) => `<option value="${esc(p)}" ${p === selected ? "selected" : ""}>${esc(p)}</option>`).join("") + `<option value="__new__">＋ Nowy gracz…</option>`;
}
function corpOptions(selected = "") {
    return (
        `<option value="">Wybierz…</option>` +
        [...CORPS]
            .sort((a, b) => a.name.localeCompare(b.name, "pl"))
            .map((c) => `<option value="${c.key}" ${c.key === selected ? "selected" : ""}>${esc(c.name)}</option>`)
            .join("")
    );
}

function playerBlock(s = {}) {
    const el = document.createElement("fieldset");
    el.className = "pblock";
    el.innerHTML = `
      <legend class="sr-only">Gracz</legend>
      <div class="pblock-head"><span class="pblock-num"></span><button type="button" class="icon-btn icon-btn-sm" data-remove aria-label="Usuń gracza z gry">✕</button></div>
      <div class="seti-grid">
        <label class="field"><span>Gracz</span><select class="input f-player">${playerOptions(s.player)}</select></label>
        <label class="field"><span>Korporacja</span><select class="input f-corp">${corpOptions(s.corp)}</select></label>
        <label class="field seti-score"><span>Punkty</span><input class="input f-score" type="number" inputmode="numeric" value="${s.score ?? ""}" placeholder="pkt" /></label>
      </div>`;
    return el;
}

function renumber() {
    const blocks = $$(".pblock");
    blocks.forEach((b, i) => {
        $(".pblock-num", b).textContent = `Gracz ${i + 1}`;
        $("[data-remove]", b).hidden = blocks.length <= 1;
    });
    $("#add-player-row").hidden = blocks.length >= MAX_PLAYERS;
}

function renderAlienPicker() {
    const full = pickedAliens.length >= MAX_ALIENS;
    $("#alien-picker").innerHTML = ALIENS.map((a) => {
        const on = pickedAliens.includes(a.key);
        return `<button type="button" class="chip ${on ? "is-on" : ""}" data-alien="${a.key}" aria-pressed="${on}" ${!on && full ? "disabled" : ""}>👽 ${esc(a.name)}</button>`;
    }).join("");
    $("#alien-count").textContent = `(${pickedAliens.length}/${MAX_ALIENS})`;
}

function openForm(game = null) {
    editing = game;
    pickedAliens = game ? [...game.aliens] : [];
    $("#form-title").textContent = game ? `Edycja gry #${game.game_number}` : `Nowa gra #${Math.max(0, ...games.map((g) => g.game_number || 0)) + 1}`;
    const rows = game ? game.scores : games[0] ? games[0].scores.map((s) => ({ player: s.player })) : [{}, {}];
    $("#form-players").innerHTML = "";
    rows.forEach((s) => $("#form-players").appendChild(playerBlock(s)));
    renumber();
    renderAlienPicker();
    $("#f-img").value = "";
    $("#f-img-current").textContent = game?.img_url ? "(jest – wybierz nowe, żeby podmienić)" : "";
    $("#form-error").hidden = true;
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
    const scores = [];
    for (const [i, b] of $$(".pblock").entries()) {
        const player = $(".f-player", b).value;
        const corp = $(".f-corp", b).value;
        const raw = $(".f-score", b).value.trim();
        if (!player) return showFormError(`Wybierz gracza nr ${i + 1}.`);
        if (!corp) {
            // nowe gry wymagają korporacji; starą grę bez korporacji można edytować bez niej
            const old = editing?.scores.find((s) => s.player === player);
            if (!(old && !old.corp)) return showFormError(`Wybierz korporację gracza ${player}.`);
        }
        if (raw === "" || !Number.isInteger(Number(raw))) return showFormError(`Wpisz punkty gracza ${player}.`);
        scores.push(corp ? { player, score: Number(raw), corp } : { player, score: Number(raw) });
    }
    if (new Set(scores.map((s) => s.player)).size !== scores.length) return showFormError("Ten sam gracz jest wybrany dwa razy.");
    const corps = scores.map((s) => s.corp).filter(Boolean);
    if (new Set(corps).size !== corps.length) return showFormError("Dwóch graczy nie może grać tą samą korporacją.");
    const btn = $("#form-save");
    btn.disabled = true;
    btn.textContent = "Zapisywanie…";
    try {
        let img = editing?.img_url || null;
        if ($("#f-img").files.length) {
            img = await addBoardImage($("#f-img"));
            if (!img) throw new Error("Nie udało się wysłać zdjęcia.");
        }
        const body = { scores, img_url: img, aliens: pickedAliens };
        let res;
        if (editing) res = await fetch(`${SUPABASE_URL}/rest/v1/seti_games?id=eq.${editing.id}`, { method: "PATCH", headers: sbHeaders({ Prefer: "return=minimal" }), body: JSON.stringify(body) });
        else {
            body.game_number = Math.max(0, ...games.map((g) => g.game_number || 0)) + 1;
            res = await fetch(`${SUPABASE_URL}/rest/v1/seti_games`, { method: "POST", headers: sbHeaders({ Prefer: "return=minimal" }), body: JSON.stringify(body) });
        }
        if (!res.ok) throw new Error((await res.text()) || res.statusText);
        closeSheet($("#game-sheet"));
        await refresh();
    } catch (e) {
        console.error("Błąd zapisu gry SETI:", e);
        showFormError(e.message || "Nie udało się zapisać gry.");
    } finally {
        btn.disabled = false;
        btn.textContent = "Zapisz grę";
    }
}

async function deleteGame(id) {
    const g = games.find((x) => x.id === id);
    if (!g || !confirm(`Usunąć grę SETI #${g.game_number}?`)) return;
    const res = await fetch(`${SUPABASE_URL}/rest/v1/seti_games?id=eq.${id}`, { method: "DELETE", headers: sbHeaders() });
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
        $("#form-players").appendChild(playerBlock({}));
        return renumber();
    }
    const rm = t.closest("[data-remove]");
    if (rm) {
        rm.closest(".pblock").remove();
        return renumber();
    }
    const al = t.closest("[data-alien]");
    if (al) {
        const k = al.dataset.alien;
        pickedAliens = pickedAliens.includes(k) ? pickedAliens.filter((x) => x !== k) : [...pickedAliens, k].slice(0, MAX_ALIENS);
        return renderAlienPicker();
    }
});

document.addEventListener("change", async (ev) => {
    if (ev.target.closest("#game-form")) $("#form-error").hidden = true;
    const sel = ev.target.closest(".f-player");
    if (!sel || sel.value !== "__new__") return;
    const name = (prompt("Imię nowego gracza:") || "").trim();
    if (!name) {
        sel.value = "";
        return;
    }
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
});
document.addEventListener("input", (ev) => {
    if (ev.target.closest("#game-form")) $("#form-error").hidden = true;
});
document.addEventListener("focusin", (ev) => {
    if (ev.target.matches?.(".f-score")) setTimeout(() => ev.target.select(), 0);
});
$("#game-form").addEventListener("submit", saveForm);

const params = new URLSearchParams(location.search);
if (location.hash === "#statystyki") showTab("stats");
refresh().then(() => {
    const p = params.get("gracz");
    if (p && games.some((g) => g.scores.some((s) => s.player === p))) openPlayer(p);
});
