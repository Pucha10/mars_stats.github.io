// Tysiąc – wspólna logika listy gier i ekranu gry. Wymaga js/ui-core.js.
// Tabele: tysiac_games {id, game_number, players[], status, winner, password_plain, created_at}
//         tysiac_rounds {id, game_id, round_number, shuffler, bid_winner, bid_amount, scores {gracz: liczba | "BOMBA"}}
const GOAL = 1000;
const BOMB = "BOMBA";
const tNum = (v) => (v === BOMB ? 0 : parseInt(v, 10) || 0);

// Rozdaje i "na musiku" – tak samo jak w starej stronie i w grze na żywo
const tShuffler = (players, rounds) => players[rounds.length % players.length];
const tMusik = (players, rounds) =>
    rounds.length === 0 ? players[1 % players.length] : players[(rounds.length + 1) % players.length];

function analyzeTysiac(game, rounds) {
    const players = game.players || [];
    const totals = Object.fromEntries(players.map((p) => [p, 0]));
    const made = Object.fromEntries(players.map((p) => [p, 0]));
    const history = Object.fromEntries(players.map((p) => [p, [0]]));
    const minTotal = Object.fromEntries(players.map((p) => [p, 0]));
    const bombs = Object.fromEntries(players.map((p) => [p, 0]));
    const results = rounds.map((r) => {
        const scores = r.scores || {};
        const bomb = players.find((p) => scores[p] === BOMB) || null;
        const bidder = bomb ? null : r.bid_winner || null;
        const amount = bidder ? Number(r.bid_amount) || 0 : 0;
        const ok = bidder ? tNum(scores[bidder]) >= 0 : null;
        players.forEach((p) => {
            totals[p] += tNum(scores[p]);
            minTotal[p] = Math.min(minTotal[p], totals[p]);
            history[p].push(totals[p]);
        });
        if (bomb) bombs[bomb]++;
        if (bidder && ok && bidder in made) made[bidder]++;
        return { round: r, scores, bomb, bidder, amount, ok };
    });
    const standings = players
        .map((name) => ({ name, pts: totals[name], made: made[name] }))
        .sort((a, b) => b.pts - a.pts || b.made - a.made);
    standings.forEach((st, i) => {
        const prev = standings[i - 1];
        st.rank = prev && prev.pts === st.pts && prev.made === st.made ? prev.rank : i + 1;
    });
    return { players, totals, made, history, minTotal, bombs, results, standings };
}

// Zwycięzca przy ręcznym zakończeniu: punkty, potem ugrane licytacje (jak dotąd)
function tWinnerOf(a) {
    const st = a.standings;
    if (!st.length) return null;
    return st.length > 1 && st[0].pts === st[1].pts && st[0].made === st[1].made ? "Remis" : st[0].name;
}

// Zaokrąglenie punktów obrońcy (jak w grze na żywo): 5 w dół, 6+ w górę
function tRound(val) {
    const abs = Math.abs(val);
    const rem = abs % 10;
    const r = rem >= 6 ? abs + (10 - rem) : abs - rem;
    return val >= 0 ? r : -r;
}
