// Remik – wspólna logika dla listy gier (remik_stats.html) i ekranu gry (remik_detale.html).
// Tabele: remik_games {id, game_number, players[], status ongoing|finished, winner, created_at, passwordHash}
//         remik_rounds {id, game_id, round_number, shuffler, cards {gracz: liczba kart}}
// Wymaga js/ui-core.js.
// Zasada: kto ma 0 kart, wygrywa rozdanie i dostaje sumę kart pozostałych; reszta traci swoje karty.

// Ustawienia gry. Remik to domyślne; Rumikub nadpisuje je przez window.GAME_CFG (rumikub*.html).
const GAME = Object.assign(
    {
        name: "Remik",
        gamesTable: "remik_games",
        roundsTable: "remik_rounds",
        listPage: "remik_stats.html",
        detailPage: "remik_detale.html",
        maxPlayers: 10,
        passwordMode: "sha256", // hash + plain_passwords (jak dotąd w Remiku); "plain" = jawne hasło w passwordHash (Rumikub)
        round: ["rozdanie", "rozdania", "rozdań"],
        roundWon: ["wygrane rozdanie", "wygrane rozdania", "wygranych rozdań"],
        roundShort: "rozd.",
        roundCap: "Rozdanie",
        roundsCap: "Rozdania",
        inRounds: "W rozdaniach",
        inRound: "w rozdaniu",
        roundPct: "Rozd. %",
        roundRateLabel: "wygr. rozdań",
        dealer: "Rozdaje",
        dealerNow: "Teraz rozdaje",
        dealerShort: "Rozd.",
        dealerNoun: "Rozdający",
        dealerEffect: "Efekt rozdającego",
        dealerWonFact: "Rozdający wygrał",
        dealing: "Gdy rozdaje / gdy nie rozdaje",
        dealHelps: "– rozdawanie pomaga!",
        dealHurts: "– rozdający ma pod górkę",
        out: "Zszedł",
        outQ: "Kto zszedł z ręki?",
        outWhat: "zejście z ręki",
        unit: "karty",
        unitGen: "kart",
        icon: "🃏",
    },
    window.GAME_CFG || {},
);
const roundsWord = (n) => plural(n, ...GAME.round);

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


// Sprawdza hasło gry (Remik: SHA-256 jak dotąd; Rumikub: jawne hasło jak dotąd)
async function checkGamePassword(gameId) {
    const pass = prompt("Podaj hasło gry:");
    if (pass == null) return false;
    const rows = await sbFetchAll(`${GAME.gamesTable}?id=eq.${gameId}&select=passwordHash`);
    const real = rows[0]?.passwordHash;
    const given = GAME.passwordMode === "plain" ? pass : await sha256(pass);
    if (real !== given) {
        alert("Niepoprawne hasło!");
        return false;
    }
    return true;
}

// Nowa gra: zapis i przejście do jej ekranu
async function createRoundGame(data) {
    if (GAME.passwordMode === "sha256") return addNewRemikGame(data); // supaBaseScript.js – jak dotąd
    const res = await fetch(`${SUPABASE_URL}/rest/v1/${GAME.gamesTable}`, {
        method: "POST",
        headers: sbHeaders({ Prefer: "return=representation" }),
        body: JSON.stringify(data),
    });
    if (!res.ok) throw new Error((await res.text()) || res.statusText);
    const rows = await res.json();
    location.href = `${GAME.detailPage}?id=${rows[0].id}`;
}
