// SETI: każda gra to 1–4 graczy z punktami i opcjonalne zdjęcie planszy.
// Tabela w Supabase: seti_games (game_number, created_at, scores jsonb [{player, score}], img_url, aliens text[])
const SETI_MAX_PLAYERS = 4;
// 5 gatunków z podstawki + 3 z dodatku; w każdej rozgrywce pojawiają się 2.
const SETI_ALIENS = [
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
const SETI_MAX_ALIENS = 2;
const alienName = (key) => SETI_ALIENS.find((a) => a.key === key)?.name ?? key;
// Korporacje: każdy gracz gra jedną; zapisywana w scores[].corp (klucz poniżej).
const SETI_CORPS = [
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
const corpName = (key) => SETI_CORPS.find((c) => c.key === key)?.name ?? key;
let selectedAliens = [];
let setiPlayers = [];
let setiGames = [];

const setiHeaders = () => ({
    apikey: SUPABASE_KEY,
    Authorization: `Bearer ${SUPABASE_KEY}`,
    "Content-Type": "application/json",
});

const escapeHtml = (s) =>
    String(s ?? "").replace(
        /[&<>"']/g,
        (c) =>
            ({
                "&": "&amp;",
                "<": "&lt;",
                ">": "&gt;",
                '"': "&quot;",
                "'": "&#39;",
            })[c],
    );

document.addEventListener("DOMContentLoaded", async () => {
    const players = (await getPlayersList()) || [];
    setiPlayers = players
        .map((p) => p.Name)
        .sort((a, b) => a.localeCompare(b, "pl"));
    renderSetiRows();
    renderAlienPicker();
    await loadSetiGames();
});

function renderSetiRows() {
    const options = [
        '<option value="">— brak —</option>',
        ...setiPlayers.map(
            (n) => `<option value="${escapeHtml(n)}">${escapeHtml(n)}</option>`,
        ),
    ].join("");
    const corpOptions = [
        '<option value="">— korporacja —</option>',
        ...[...SETI_CORPS]
            .sort((a, b) => a.name.localeCompare(b.name, "pl"))
            .map(
                (c) =>
                    `<option value="${c.key}">${escapeHtml(c.name)}</option>`,
            ),
    ].join("");
    document.getElementById("seti-rows").innerHTML = Array.from(
        { length: SETI_MAX_PLAYERS },
        (_, i) => `
        <div class="seti-row">
            <span class="seti-row-num">${i + 1}.</span>
            <select class="seti-input seti-player" aria-label="Gracz ${i + 1}">${options}</select>
            <select class="seti-input seti-corp" aria-label="Korporacja gracza ${i + 1}">${corpOptions}</select>
            <input type="number" inputmode="numeric" class="seti-input seti-score-input" placeholder="punkty" aria-label="Punkty gracza ${i + 1}" />
        </div>`,
    ).join("");
}

function renderAlienPicker() {
    const full = selectedAliens.length >= SETI_MAX_ALIENS;
    document.getElementById("seti-aliens").innerHTML = SETI_ALIENS.map((a) => {
        const on = selectedAliens.includes(a.key);
        return `<button type="button" class="seti-alien-chip ${on ? "is-on" : ""}" ${!on && full ? "disabled" : ""} aria-pressed="${on}" onclick="toggleAlien('${a.key}')">${escapeHtml(a.name)}</button>`;
    }).join("");
}

function toggleAlien(key) {
    selectedAliens = selectedAliens.includes(key)
        ? selectedAliens.filter((k) => k !== key)
        : [...selectedAliens, key].slice(0, SETI_MAX_ALIENS);
    renderAlienPicker();
}

function showSetiTab(tab) {
    document
        .querySelectorAll(".seti-tab")
        .forEach((b) => b.classList.toggle("is-active", b.dataset.tab === tab));
    document
        .getElementById("seti-list")
        .classList.toggle("seti-hidden", tab !== "games");
    document
        .getElementById("seti-stats")
        .classList.toggle("seti-hidden", tab !== "stats");
    if (tab === "stats") renderSetiStats();
}

function toggleSetiForm(force) {
    const form = document.getElementById("seti-form");
    const show =
        typeof force === "boolean"
            ? force
            : form.classList.contains("seti-hidden");
    form.classList.toggle("seti-hidden", !show);
    if (show) form.scrollIntoView({ behavior: "smooth", block: "start" });
    else resetSetiForm();
}

function resetSetiForm() {
    document
        .querySelectorAll(".seti-player, .seti-corp")
        .forEach((s) => (s.value = ""));
    document
        .querySelectorAll(".seti-score-input")
        .forEach((i) => (i.value = ""));
    document.getElementById("seti-image").value = "";
    selectedAliens = [];
    renderAlienPicker();
    showSetiError("");
}

function showSetiError(msg) {
    const el = document.getElementById("seti-error");
    el.textContent = msg;
    el.classList.toggle("seti-hidden", !msg);
}

async function loadSetiGames() {
    const list = document.getElementById("seti-list");
    try {
        const res = await fetch(
            `${SUPABASE_URL}/rest/v1/seti_games?order=game_number.desc`,
            { headers: setiHeaders() },
        );
        if (!res.ok) throw new Error(res.statusText);
        setiGames = await res.json();
        renderSetiGames();
        if (
            !document
                .getElementById("seti-stats")
                .classList.contains("seti-hidden")
        )
            renderSetiStats();
    } catch (err) {
        console.error("Błąd pobierania gier SETI:", err);
        list.innerHTML =
            '<div class="seti-empty" style="color:#d93025">Nie udało się wczytać gier.</div>';
    }
}

function renderSetiGames() {
    const list = document.getElementById("seti-list");
    if (!setiGames.length) {
        list.innerHTML =
            '<div class="seti-empty">Brak zapisanych gier. Kliknij „+ Nowa Gra”, aby dodać pierwszą!</div>';
        return;
    }
    list.innerHTML = setiGames
        .map((g) => {
            const scores = [...g.scores].sort((a, b) => b.score - a.score);
            const best = scores[0]?.score;
            const date = new Date(g.created_at).toLocaleDateString("pl-PL", {
                day: "numeric",
                month: "long",
                year: "numeric",
            });
            return `
            <article class="seti-game">
                <div class="seti-game-head">
                    <span class="seti-game-num">Gra #${g.game_number}</span>
                    <span class="seti-game-date">${date}</span>
                </div>
                ${(g.aliens || []).length ? `<div class="seti-game-aliens">${g.aliens.map((a) => `<span class="seti-alien-tag">👽 ${escapeHtml(alienName(a))}</span>`).join("")}</div>` : ""}
                <div class="seti-scores">
                    ${scores
                        .map(
                            (s) => `
                        <div class="seti-score ${s.score === best ? "is-winner" : ""}">
                            <span class="seti-score-who">
                                <span>${s.score === best ? "🏆 " : ""}${escapeHtml(s.player)}</span>
                                ${s.corp ? `<small class="seti-score-corp">🏢 ${escapeHtml(corpName(s.corp))}</small>` : ""}
                            </span>
                            <b>${s.score}</b>
                        </div>`,
                        )
                        .join("")}
                </div>
                <div class="seti-game-foot">
                    ${g.img_url ? `<a class="seti-photo" href="${escapeHtml(g.img_url)}" target="_blank" rel="noopener">🖼️ Zobacz zdjęcie planszy</a>` : '<span class="seti-game-date">bez zdjęcia</span>'}
                    <button class="btn-action btn-delete" onclick="deleteSetiGame(${g.id}, ${g.game_number})">Usuń</button>
                </div>
            </article>`;
        })
        .join("");
}

async function saveSetiGame() {
    showSetiError("");
    const players = [...document.querySelectorAll(".seti-player")].map(
        (s) => s.value,
    );
    const points = [...document.querySelectorAll(".seti-score-input")].map(
        (i) => i.value.trim(),
    );
    const corps = [...document.querySelectorAll(".seti-corp")].map(
        (s) => s.value,
    );
    const scores = [];
    for (let i = 0; i < SETI_MAX_PLAYERS; i++) {
        if (!players[i] && !points[i] && !corps[i]) continue;
        if (!players[i])
            return showSetiError(`Wybierz gracza w wierszu ${i + 1}.`);
        if (!corps[i])
            return showSetiError(`Wybierz korporację gracza ${players[i]}.`);
        if (points[i] === "" || !Number.isInteger(Number(points[i])))
            return showSetiError(`Wpisz punkty gracza ${players[i]}.`);
        scores.push({
            player: players[i],
            score: Number(points[i]),
            corp: corps[i],
        });
    }
    if (!scores.length)
        return showSetiError("Dodaj co najmniej jednego gracza.");
    if (new Set(scores.map((s) => s.player)).size !== scores.length)
        return showSetiError("Ten sam gracz jest wybrany dwa razy.");
    if (new Set(scores.map((s) => s.corp)).size !== scores.length)
        return showSetiError("Dwóch graczy nie może grać tą samą korporacją.");

    const btn = document.getElementById("seti-save");
    btn.disabled = true;
    btn.textContent = "Zapisywanie…";
    try {
        const fileInput = document.getElementById("seti-image");
        const imgUrl = fileInput.files.length
            ? await addBoardImage(fileInput)
            : null;
        if (fileInput.files.length && !imgUrl)
            throw new Error("Nie udało się wysłać zdjęcia.");
        const nextNumber = (setiGames[0]?.game_number || 0) + 1;
        const res = await fetch(`${SUPABASE_URL}/rest/v1/seti_games`, {
            method: "POST",
            headers: { ...setiHeaders(), Prefer: "return=minimal" },
            body: JSON.stringify({
                game_number: nextNumber,
                scores,
                img_url: imgUrl,
                aliens: selectedAliens,
            }),
        });
        if (!res.ok) throw new Error((await res.text()) || res.statusText);
        toggleSetiForm(false);
        await loadSetiGames();
    } catch (err) {
        console.error("Błąd zapisu gry SETI:", err);
        showSetiError(err.message || "Nie udało się zapisać gry.");
    } finally {
        btn.disabled = false;
        btn.textContent = "💾 Zapisz grę";
    }
}

async function deleteSetiGame(id, gameNumber) {
    if (!confirm(`Czy na pewno chcesz usunąć grę SETI nr ${gameNumber}?`))
        return;
    const res = await fetch(`${SUPABASE_URL}/rest/v1/seti_games?id=eq.${id}`, {
        method: "DELETE",
        headers: setiHeaders(),
    });
    if (!res.ok) return alert("Nie udało się usunąć gry.");
    await loadSetiGames();
}

// ---------- statystyki ----------
function renderSetiStats() {
    const box = document.getElementById("seti-stats");
    if (!setiGames.length) {
        box.innerHTML =
            '<div class="seti-empty">Brak gier — statystyki pojawią się po pierwszej rozgrywce.</div>';
        return;
    }
    // gracze: zwycięzcą jest każdy z najwyższym wynikiem (remis = wygrana obu)
    const players = new Map();
    for (const g of setiGames) {
        const best = Math.max(...g.scores.map((s) => s.score));
        for (const s of g.scores) {
            const p = players.get(s.player) ?? {
                name: s.player,
                games: 0,
                wins: 0,
                total: 0,
                best: -Infinity,
            };
            p.games += 1;
            p.total += s.score;
            p.best = Math.max(p.best, s.score);
            if (s.score === best) p.wins += 1;
            players.set(s.player, p);
        }
    }
    const rows = [...players.values()]
        .map((p) => ({
            ...p,
            rate: (p.wins / p.games) * 100,
            avg: p.total / p.games,
        }))
        .sort((a, b) => b.rate - a.rate || b.wins - a.wins || b.avg - a.avg);
    const wrClass = (r) =>
        r >= 50 ? "wr-high" : r <= 20 ? "wr-low" : "wr-mid";
    const fmt = (n) =>
        (Number.isInteger(n) ? n : n.toFixed(1)).toString().replace(".", ",");

    // kosmici: w ilu grach (z zapisanymi kosmitami) wystąpił dany gatunek
    const withAliens = setiGames.filter((g) => (g.aliens || []).length);
    const alienRows = SETI_ALIENS.map((a) => {
        const count = withAliens.filter((g) => g.aliens.includes(a.key)).length;
        return {
            ...a,
            count,
            pct: withAliens.length ? (count / withAliens.length) * 100 : 0,
        };
    }).sort((a, b) => b.count - a.count);

    // korporacje: liczymy tylko wpisy z zapisaną korporacją
    const corpEntries = setiEntries().filter((e) => e.corp);
    const corpRows = SETI_CORPS.map((c) =>
        summarize(
            c,
            corpEntries.filter((e) => e.corp === c.key),
        ),
    ).sort(
        (a, b) =>
            (b.games > 0) - (a.games > 0) ||
            b.rate - a.rate ||
            b.games - a.games ||
            b.avg - a.avg,
    );

    box.innerHTML = `
        <section class="seti-stat-card">
            <h3>👤 Gracze</h3>
            <div class="seti-player-stats">
                ${rows
                    .map(
                        (p) => `
                    <button type="button" class="seti-pstat" onclick="openSetiPlayer(this.dataset.player)" data-player="${escapeHtml(p.name)}" aria-label="Szczegóły gracza ${escapeHtml(p.name)}">
                        <div class="seti-pstat-head"><span>${escapeHtml(p.name)}</span><span class="${wrClass(p.rate)}">${fmt(p.rate)}%</span></div>
                        <div class="seti-kpis">
                            <div><span>Gry</span><b>${p.games}</b></div>
                            <div><span>Wygrane</span><b>${p.wins}</b></div>
                            <div><span>Śr. pkt</span><b>${fmt(p.avg)}</b></div>
                            <div><span>Rekord</span><b>${p.best}</b></div>
                        </div>
                        <span class="seti-pstat-more">📊 Szczegóły i korporacje ›</span>
                    </button>`,
                    )
                    .join("")}
            </div>
            <p class="seti-note">Winratio = wygrane / rozegrane gry. Przy remisie na pierwszym miejscu wygrana liczy się każdemu z remisujących. Kliknij gracza, żeby zobaczyć jego wyniki każdą korporacją.</p>
        </section>
        <section class="seti-stat-card">
            <h3>🏢 Korporacje</h3>
            ${
                corpEntries.length
                    ? `${corpTable(corpRows)}
            <p class="seti-note">Liczone z ${corpEntries.length} ${corpEntries.length === 1 ? "wyniku gracza" : "wyników graczy"} z wybraną korporacją (starsze gry bez korporacji są pomijane).</p>`
                    : '<p class="seti-note">Żadna gra nie ma jeszcze zapisanych korporacji. Pojawią się tu po pierwszej grze dodanej z korporacjami.</p>'
            }
        </section>
        <section class="seti-stat-card">
            <h3>👽 Kosmici</h3>
            ${
                withAliens.length
                    ? `
            <div class="seti-bars">
                ${alienRows
                    .map(
                        (a) => `
                    <div class="seti-bar">
                        <span>${escapeHtml(a.name)}</span>
                        <span class="seti-bar-track"><span class="seti-bar-fill" style="width:${a.pct}%"></span></span>
                        <span class="seti-bar-val">${a.count}× · ${fmt(Math.round(a.pct))}% gier</span>
                    </div>`,
                    )
                    .join("")}
            </div>
            <p class="seti-note">Procent liczony z ${withAliens.length} ${withAliens.length === 1 ? "gry" : "gier"} z zaznaczonymi kosmitami. W każdej grze występują 2 gatunki, więc procenty sumują się do ok. 200%.</p>`
                    : '<p class="seti-note">Żadna gra nie ma jeszcze zaznaczonych kosmitów.</p>'
            }
        </section>`;
}

// ---------- korporacje i karta gracza ----------
const setiFmt = (n) =>
    (Number.isInteger(n) ? n : n.toFixed(1)).toString().replace(".", ",");
const setiWrClass = (r) => (r >= 50 ? "wr-high" : r <= 20 ? "wr-low" : "wr-mid");

// Spłaszcza gry do listy wyników: {player, score, corp, win, game}
function setiEntries() {
    const out = [];
    for (const g of setiGames) {
        const best = Math.max(...g.scores.map((s) => s.score));
        for (const s of g.scores)
            out.push({
                player: s.player,
                score: s.score,
                corp: s.corp || null,
                win: s.score === best,
                game: g,
            });
    }
    return out;
}

function summarize(base, entries) {
    const games = entries.length;
    const wins = entries.filter((e) => e.win).length;
    const total = entries.reduce((sum, e) => sum + e.score, 0);
    return {
        ...base,
        games,
        wins,
        losses: games - wins,
        rate: games ? (wins / games) * 100 : 0,
        avg: games ? total / games : 0,
        best: games ? Math.max(...entries.map((e) => e.score)) : null,
    };
}

function corpTable(rows) {
    return `
        <div class="seti-ctable" role="table">
            <div class="seti-crow seti-crow-head" role="row">
                <span role="columnheader">Korporacja</span>
                <span role="columnheader">Gry</span>
                <span role="columnheader">Wygr.</span>
                <span role="columnheader">Win %</span>
                <span role="columnheader">Śr. pkt</span>
                <span role="columnheader" class="seti-col-best">Rekord</span>
            </div>
            ${rows
                .map(
                    (c) => `
                <div class="seti-crow ${c.games ? "" : "is-empty"}" role="row">
                    <span role="cell" class="seti-cname">${escapeHtml(c.name)}</span>
                    <span role="cell">${c.games}</span>
                    <span role="cell" class="wr-high">${c.wins}</span>
                    <span role="cell">${c.games ? `<b class="${setiWrClass(c.rate)}">${setiFmt(Math.round(c.rate * 10) / 10)}%</b>` : "–"}</span>
                    <span role="cell">${c.games ? setiFmt(c.avg) : "–"}</span>
                    <span role="cell" class="seti-col-best">${c.best ?? "–"}</span>
                </div>`,
                )
                .join("")}
        </div>`;
}

function openSetiPlayer(name) {
    const all = setiEntries().filter((e) => e.player === name);
    if (!all.length) return;
    const total = summarize({ name }, all);
    const withCorp = all.filter((e) => e.corp);
    const noCorp = all.length - withCorp.length;

    const corpRows = SETI_CORPS.map((c) =>
        summarize(
            c,
            withCorp.filter((e) => e.corp === c.key),
        ),
    ).sort(
        (a, b) =>
            b.games - a.games || b.rate - a.rate || b.avg - a.avg,
    );
    const played = corpRows.filter((c) => c.games);
    const favourite = played[0];
    // najlepsza: najwyższe winratio, przy remisie więcej gier i wyższa średnia
    const bestCorp = [...played].sort(
        (a, b) => b.rate - a.rate || b.games - a.games || b.avg - a.avg,
    )[0];

    // ostatnie 5 gier gracza
    const recent = all
        .slice()
        .sort((a, b) => b.game.game_number - a.game.game_number)
        .slice(0, 5);

    document.getElementById("seti-modal-title").textContent = name;
    document.getElementById("seti-modal-body").innerHTML = `
        <div class="seti-mkpis">
            <div><b>${total.games}</b><span>Gry</span></div>
            <div><b class="wr-high">${total.wins}</b><span>Wygrane</span></div>
            <div><b class="${setiWrClass(total.rate)}">${setiFmt(Math.round(total.rate * 10) / 10)}%</b><span>Winratio</span></div>
            <div><b>${setiFmt(total.avg)}</b><span>Śr. pkt</span></div>
            <div><b>${total.best}</b><span>Rekord</span></div>
        </div>
        ${
            played.length
                ? `<div class="seti-mhighlights">
            <div><span>Najczęściej gra</span><b>🏢 ${escapeHtml(favourite.name)}</b><small>${favourite.games}× · ${setiFmt(Math.round(favourite.rate))}% wygranych</small></div>
            <div><span>Najlepiej idzie</span><b>🏆 ${escapeHtml(bestCorp.name)}</b><small>${bestCorp.wins}/${bestCorp.games} wygranych · śr. ${setiFmt(bestCorp.avg)} pkt</small></div>
        </div>
        <h4 class="seti-mh">🏢 Wyniki wg korporacji</h4>
        ${corpTable(corpRows)}
        <p class="seti-note">Wyszarzone korporacje — jeszcze nimi nie grał.${noCorp ? ` ${noCorp} ${noCorp === 1 ? "starsza gra nie ma" : "starszych gier nie ma"} zapisanej korporacji i ${noCorp === 1 ? "liczy" : "liczą"} się tylko do sumy na górze.` : ""}</p>`
                : '<p class="seti-note">Ten gracz nie ma jeszcze gier z zapisaną korporacją.</p>'
        }
        <h4 class="seti-mh">🕑 Ostatnie gry</h4>
        <div class="seti-mrecent">
            ${recent
                .map(
                    (e) => `
                <div class="${e.win ? "is-win" : ""}">
                    <span>#${e.game.game_number}${e.corp ? ` · ${escapeHtml(corpName(e.corp))}` : ""}</span>
                    <b>${e.win ? "🏆 " : ""}${e.score} pkt</b>
                </div>`,
                )
                .join("")}
        </div>`;

    const modal = document.getElementById("seti-modal");
    modal.classList.remove("seti-hidden");
    document.body.classList.add("seti-modal-open");
    modal.querySelector(".seti-modal-close").focus();
}

function closeSetiPlayer() {
    document.getElementById("seti-modal").classList.add("seti-hidden");
    document.body.classList.remove("seti-modal-open");
}

document.addEventListener("keydown", (e) => {
    if (e.key === "Escape") closeSetiPlayer();
});
