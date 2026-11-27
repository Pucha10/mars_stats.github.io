// SETI: każda gra to 1–4 graczy z punktami i opcjonalne zdjęcie planszy.
// Tabela w Supabase: seti_games (game_number, created_at, scores jsonb [{player, score}], img_url, aliens text[])
const SETI_MAX_PLAYERS = 4;
// 5 gatunków z podstawowej wersji gry; w każdej rozgrywce pojawiają się 2.
const SETI_ALIENS = [
    { key: "maskamici", name: "Maskamici" },
    { key: "egzercjanie", name: "Egzercjanie" },
    { key: "oumuamua", name: "'Oumuamua" },
    { key: "centaurianie", name: "Centaurianie" },
    { key: "anomalie", name: "Anomalie" },
];
const SETI_MAX_ALIENS = 2;
const alienName = (key) => SETI_ALIENS.find((a) => a.key === key)?.name ?? key;
let selectedAliens = [];
let setiPlayers = [];
let setiGames = [];

const setiHeaders = () => ({
    apikey: SUPABASE_KEY,
    Authorization: `Bearer ${SUPABASE_KEY}`,
    "Content-Type": "application/json",
});

const escapeHtml = (s) =>
    String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]);

document.addEventListener("DOMContentLoaded", async () => {
    const players = (await getPlayersList()) || [];
    setiPlayers = players.map((p) => p.Name).sort((a, b) => a.localeCompare(b, "pl"));
    renderSetiRows();
    renderAlienPicker();
    await loadSetiGames();
});

function renderSetiRows() {
    const options = ['<option value="">— brak —</option>', ...setiPlayers.map((n) => `<option value="${escapeHtml(n)}">${escapeHtml(n)}</option>`)].join("");
    document.getElementById("seti-rows").innerHTML = Array.from({ length: SETI_MAX_PLAYERS }, (_, i) => `
        <div class="seti-row">
            <span class="seti-row-num">${i + 1}.</span>
            <select class="seti-input seti-player" aria-label="Gracz ${i + 1}">${options}</select>
            <input type="number" inputmode="numeric" class="seti-input seti-score-input" placeholder="punkty" aria-label="Punkty gracza ${i + 1}" />
        </div>`).join("");
}

function renderAlienPicker() {
    const full = selectedAliens.length >= SETI_MAX_ALIENS;
    document.getElementById("seti-aliens").innerHTML = SETI_ALIENS.map((a) => {
        const on = selectedAliens.includes(a.key);
        return `<button type="button" class="seti-alien-chip ${on ? "is-on" : ""}" ${!on && full ? "disabled" : ""} aria-pressed="${on}" onclick="toggleAlien('${a.key}')">${escapeHtml(a.name)}</button>`;
    }).join("");
}

function toggleAlien(key) {
    selectedAliens = selectedAliens.includes(key) ? selectedAliens.filter((k) => k !== key) : [...selectedAliens, key].slice(0, SETI_MAX_ALIENS);
    renderAlienPicker();
}

function showSetiTab(tab) {
    document.querySelectorAll(".seti-tab").forEach((b) => b.classList.toggle("is-active", b.dataset.tab === tab));
    document.getElementById("seti-list").classList.toggle("seti-hidden", tab !== "games");
    document.getElementById("seti-stats").classList.toggle("seti-hidden", tab !== "stats");
    if (tab === "stats") renderSetiStats();
}

function toggleSetiForm(force) {
    const form = document.getElementById("seti-form");
    const show = typeof force === "boolean" ? force : form.classList.contains("seti-hidden");
    form.classList.toggle("seti-hidden", !show);
    if (show) form.scrollIntoView({ behavior: "smooth", block: "start" });
    else resetSetiForm();
}

function resetSetiForm() {
    document.querySelectorAll(".seti-player").forEach((s) => (s.value = ""));
    document.querySelectorAll(".seti-score-input").forEach((i) => (i.value = ""));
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
        const res = await fetch(`${SUPABASE_URL}/rest/v1/seti_games?order=game_number.desc`, { headers: setiHeaders() });
        if (!res.ok) throw new Error(res.statusText);
        setiGames = await res.json();
        renderSetiGames();
        if (!document.getElementById("seti-stats").classList.contains("seti-hidden")) renderSetiStats();
    } catch (err) {
        console.error("Błąd pobierania gier SETI:", err);
        list.innerHTML = '<div class="seti-empty" style="color:#d93025">Nie udało się wczytać gier.</div>';
    }
}

function renderSetiGames() {
    const list = document.getElementById("seti-list");
    if (!setiGames.length) {
        list.innerHTML = '<div class="seti-empty">Brak zapisanych gier. Kliknij „+ Nowa Gra”, aby dodać pierwszą!</div>';
        return;
    }
    list.innerHTML = setiGames
        .map((g) => {
            const scores = [...g.scores].sort((a, b) => b.score - a.score);
            const best = scores[0]?.score;
            const date = new Date(g.created_at).toLocaleDateString("pl-PL", { day: "numeric", month: "long", year: "numeric" });
            return `
            <article class="seti-game">
                <div class="seti-game-head">
                    <span class="seti-game-num">Gra #${g.game_number}</span>
                    <span class="seti-game-date">${date}</span>
                </div>
                ${(g.aliens || []).length ? `<div class="seti-game-aliens">${g.aliens.map((a) => `<span class="seti-alien-tag">👽 ${escapeHtml(alienName(a))}</span>`).join("")}</div>` : ""}
                <div class="seti-scores">
                    ${scores
                        .map((s) => `
                        <div class="seti-score ${s.score === best ? "is-winner" : ""}">
                            <span>${s.score === best ? "🏆 " : ""}${escapeHtml(s.player)}</span>
                            <b>${s.score}</b>
                        </div>`)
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
    const players = [...document.querySelectorAll(".seti-player")].map((s) => s.value);
    const points = [...document.querySelectorAll(".seti-score-input")].map((i) => i.value.trim());
    const scores = [];
    for (let i = 0; i < SETI_MAX_PLAYERS; i++) {
        if (!players[i] && !points[i]) continue;
        if (!players[i]) return showSetiError(`Wybierz gracza w wierszu ${i + 1}.`);
        if (points[i] === "" || !Number.isInteger(Number(points[i]))) return showSetiError(`Wpisz punkty gracza ${players[i]}.`);
        scores.push({ player: players[i], score: Number(points[i]) });
    }
    if (!scores.length) return showSetiError("Dodaj co najmniej jednego gracza.");
    if (new Set(scores.map((s) => s.player)).size !== scores.length) return showSetiError("Ten sam gracz jest wybrany dwa razy.");

    const btn = document.getElementById("seti-save");
    btn.disabled = true;
    btn.textContent = "Zapisywanie…";
    try {
        const fileInput = document.getElementById("seti-image");
        const imgUrl = fileInput.files.length ? await addBoardImage(fileInput) : null;
        if (fileInput.files.length && !imgUrl) throw new Error("Nie udało się wysłać zdjęcia.");
        const nextNumber = (setiGames[0]?.game_number || 0) + 1;
        const res = await fetch(`${SUPABASE_URL}/rest/v1/seti_games`, {
            method: "POST",
            headers: { ...setiHeaders(), Prefer: "return=minimal" },
            body: JSON.stringify({ game_number: nextNumber, scores, img_url: imgUrl, aliens: selectedAliens }),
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
    if (!confirm(`Czy na pewno chcesz usunąć grę SETI nr ${gameNumber}?`)) return;
    const res = await fetch(`${SUPABASE_URL}/rest/v1/seti_games?id=eq.${id}`, { method: "DELETE", headers: setiHeaders() });
    if (!res.ok) return alert("Nie udało się usunąć gry.");
    await loadSetiGames();
}

// ---------- statystyki ----------
function renderSetiStats() {
    const box = document.getElementById("seti-stats");
    if (!setiGames.length) {
        box.innerHTML = '<div class="seti-empty">Brak gier — statystyki pojawią się po pierwszej rozgrywce.</div>';
        return;
    }
    // gracze: zwycięzcą jest każdy z najwyższym wynikiem (remis = wygrana obu)
    const players = new Map();
    for (const g of setiGames) {
        const best = Math.max(...g.scores.map((s) => s.score));
        for (const s of g.scores) {
            const p = players.get(s.player) ?? { name: s.player, games: 0, wins: 0, total: 0, best: -Infinity };
            p.games += 1;
            p.total += s.score;
            p.best = Math.max(p.best, s.score);
            if (s.score === best) p.wins += 1;
            players.set(s.player, p);
        }
    }
    const rows = [...players.values()]
        .map((p) => ({ ...p, rate: (p.wins / p.games) * 100, avg: p.total / p.games }))
        .sort((a, b) => b.rate - a.rate || b.wins - a.wins || b.avg - a.avg);
    const wrClass = (r) => (r >= 50 ? "wr-high" : r <= 20 ? "wr-low" : "wr-mid");
    const fmt = (n) => (Number.isInteger(n) ? n : n.toFixed(1)).toString().replace(".", ",");

    // kosmici: w ilu grach (z zapisanymi kosmitami) wystąpił dany gatunek
    const withAliens = setiGames.filter((g) => (g.aliens || []).length);
    const alienRows = SETI_ALIENS.map((a) => {
        const count = withAliens.filter((g) => g.aliens.includes(a.key)).length;
        return { ...a, count, pct: withAliens.length ? (count / withAliens.length) * 100 : 0 };
    }).sort((a, b) => b.count - a.count);

    box.innerHTML = `
        <section class="seti-stat-card">
            <h3>👤 Gracze</h3>
            <div class="seti-player-stats">
                ${rows.map((p) => `
                    <div class="seti-pstat">
                        <div class="seti-pstat-head"><span>${escapeHtml(p.name)}</span><span class="${wrClass(p.rate)}">${fmt(p.rate)}%</span></div>
                        <div class="seti-kpis">
                            <div><span>Gry</span><b>${p.games}</b></div>
                            <div><span>Wygrane</span><b>${p.wins}</b></div>
                            <div><span>Śr. pkt</span><b>${fmt(p.avg)}</b></div>
                            <div><span>Rekord</span><b>${p.best}</b></div>
                        </div>
                    </div>`).join("")}
            </div>
            <p class="seti-note">Winratio = wygrane / rozegrane gry. Przy remisie na pierwszym miejscu wygrana liczy się każdemu z remisujących.</p>
        </section>
        <section class="seti-stat-card">
            <h3>👽 Kosmici</h3>
            ${withAliens.length ? `
            <div class="seti-bars">
                ${alienRows.map((a) => `
                    <div class="seti-bar">
                        <span>${escapeHtml(a.name)}</span>
                        <span class="seti-bar-track"><span class="seti-bar-fill" style="width:${a.pct}%"></span></span>
                        <span class="seti-bar-val">${a.count}× · ${fmt(Math.round(a.pct))}% gier</span>
                    </div>`).join("")}
            </div>
            <p class="seti-note">Procent liczony z ${withAliens.length} ${withAliens.length === 1 ? "gry" : "gier"} z zaznaczonymi kosmitami. W każdej grze występują 2 gatunki, więc procenty sumują się do ok. 200%.</p>`
            : '<p class="seti-note">Żadna gra nie ma jeszcze zaznaczonych kosmitów.</p>'}
        </section>`;
}
