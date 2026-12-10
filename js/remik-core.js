// Remik – wspólna logika dla listy gier (remik_stats.html) i ekranu gry (remik_detale.html).
// Tabele: remik_games {id, game_number, players[], status ongoing|finished, winner, created_at, passwordHash}
//         remik_rounds {id, game_id, round_number, shuffler, cards {gracz: liczba kart}}
// Zasada: kto ma 0 kart, wygrywa rozdanie i dostaje sumę kart pozostałych; reszta traci swoje karty.

const $ = (sel, root = document) => root.querySelector(sel);
const $$ = (sel, root = document) => [...root.querySelectorAll(sel)];
const esc = (s) =>
    String(s ?? "").replace(
        /[&<>"']/g,
        (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c],
    );
const fmt = (n, digits = 1) => {
    if (n == null || Number.isNaN(n) || !Number.isFinite(n)) return "–";
    const r = Math.round(n * 10 ** digits) / 10 ** digits;
    return r.toLocaleString("pl-PL", { maximumFractionDigits: digits });
};
const pct = (n) => `${fmt(n)}%`;
const signed = (n) => (n > 0 ? `+${n}` : n < 0 ? `\u2212${Math.abs(n)}` : "0");
const wrClass = (r, base = 50) => (r >= base + 5 ? "good" : r <= base - 15 ? "bad" : "mid");
const plural = (n, one, few, many) =>
    n === 1 ? one : n % 10 >= 2 && n % 10 <= 4 && (n % 100 < 10 || n % 100 >= 20) ? few : many;
const dateLabel = (iso, withTime = false) =>
    iso
        ? new Date(iso).toLocaleDateString("pl-PL", {
              day: "numeric",
              month: "short",
              year: "numeric",
              ...(withTime ? { hour: "2-digit", minute: "2-digit" } : {}),
          })
        : "";
const sbHeaders = (extra = {}) => ({
    apikey: SUPABASE_KEY,
    Authorization: `Bearer ${SUPABASE_KEY}`,
    "Content-Type": "application/json",
    ...extra,
});

// Pobiera wszystkie wiersze (Supabase oddaje max ~1000 na raz)
async function sbFetchAll(path, pageSize = 1000) {
    const out = [];
    for (let from = 0; ; from += pageSize) {
        const res = await fetch(`${SUPABASE_URL}/rest/v1/${path}`, {
            headers: sbHeaders({ Range: `${from}-${from + pageSize - 1}`, "Range-Unit": "items" }),
        });
        if (!res.ok) throw new Error((await res.text()) || res.statusText);
        const rows = await res.json();
        out.push(...rows);
        if (rows.length < pageSize) return out;
    }
}

// Wynik jednego rozdania dla graczy gry
function roundResult(round, players) {
    const cards = round.cards || {};
    const winner = players.find((p) => (Number(cards[p]) || 0) === 0) ?? null;
    let pot = 0;
    players.forEach((p) => p !== winner && (pot += Number(cards[p]) || 0));
    const points = {};
    players.forEach((p) => (points[p] = p === winner ? pot : -(Number(cards[p]) || 0)));
    return { winner, pot, points, shuffler: round.shuffler, cards };
}

// Przebieg gry: wyniki po każdym rozdaniu, klasyfikacja końcowa
function analyzeGame(game, rounds) {
    const players = game.players || [];
    const totals = Object.fromEntries(players.map((p) => [p, 0]));
    const roundWins = Object.fromEntries(players.map((p) => [p, 0]));
    const history = Object.fromEntries(players.map((p) => [p, [0]]));
    const rankHistory = Object.fromEntries(players.map((p) => [p, [1]]));
    const minTotal = Object.fromEntries(players.map((p) => [p, 0]));
    const results = [];
    for (const r of rounds) {
        const res = roundResult(r, players);
        results.push({ ...res, round: r });
        players.forEach((p) => {
            totals[p] += res.points[p];
            minTotal[p] = Math.min(minTotal[p], totals[p]);
            history[p].push(totals[p]);
        });
        if (res.winner) roundWins[res.winner]++;
        rankOf(players, totals, roundWins).forEach((st) => rankHistory[st.name].push(st.rank));
    }
    const standings = rankOf(players, totals, roundWins);
    return { players, totals, roundWins, history, rankHistory, minTotal, results, standings };
}

// Klasyfikacja: punkty, potem wygrane rozdania (ex aequo dzielą miejsce)
function rankOf(players, totals, roundWins) {
    const list = players
        .map((name) => ({ name, pts: totals[name], wins: roundWins[name] }))
        .sort((a, b) => b.pts - a.pts || b.wins - a.wins);
    list.forEach((st, i) => {
        const prev = list[i - 1];
        st.rank = prev && prev.pts === st.pts && prev.wins === st.wins ? prev.rank : i + 1;
    });
    return list;
}

function nextShuffler(players, rounds) {
    if (!rounds.length) return players[0];
    const last = players.indexOf(rounds[rounds.length - 1].shuffler);
    return players[(last + 1) % players.length];
}

const medal = (rank) => (rank === 1 ? "🥇" : rank === 2 ? "🥈" : rank === 3 ? "🥉" : `${rank}.`);

// Kolory graczy na wykresach (czytelne na ciemnym tle)
const PLAYER_COLORS = ["#34d399", "#fbbf24", "#60a5fa", "#f472b6", "#a78bfa", "#fb923c", "#2dd4bf", "#f87171", "#a3e635", "#e879f9"];

// ---------- arkusze (modale od dołu) ----------
let lastFocus = null;
function openSheet(sel) {
    lastFocus = document.activeElement;
    const sheet = $(sel);
    sheet.hidden = false;
    document.documentElement.classList.add("sheet-open");
    requestAnimationFrame(() => sheet.classList.add("is-open"));
    const body = $(".sheet-body", sheet);
    if (body) body.scrollTop = 0;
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
document.addEventListener("click", (ev) => {
    if (ev.target.closest("[data-close]")) closeSheet(ev.target.closest(".sheet"));
});
document.addEventListener("keydown", (ev) => {
    if (ev.key === "Escape") $$(".sheet").forEach((s) => !s.hidden && closeSheet(s));
});

// Sprawdza hasło gry (ten sam SHA-256 co dotąd)
async function checkGamePassword(gameId) {
    const pass = prompt("Podaj hasło gry:");
    if (pass == null) return false;
    const [real, given] = await Promise.all([getGamePassword(gameId), sha256(pass)]);
    if (real !== given) {
        alert("Niepoprawne hasło!");
        return false;
    }
    return true;
}
