// Remik – ekran jednej gry (remik_detale.html?id=...)
const gameId = Number(new URLSearchParams(location.search).get("id"));
let game = null;
let rounds = [];
let A = null; // analiza gry
let chart = null;
let chartMode = "points";
let outPlayer = "";
let liveActive = false; // trwa rozdanie na żywo (remik_active_state) – tylko Remik, nie Rumikub
const HAS_LIVE = GAME.gamesTable === "remik_games";

if (!gameId) location.replace(GAME.listPage);

async function load() {
    const [g, r, lv] = await Promise.all([
        sbFetchAll(`${GAME.gamesTable}?id=eq.${gameId}&select=id,game_number,players,status,winner,created_at`),
        sbFetchAll(`${GAME.roundsTable}?game_id=eq.${gameId}&select=id,game_id,round_number,shuffler,cards&order=round_number.asc`),
        HAS_LIVE ? sbFetchAll(`remik_active_state?game_id=eq.${gameId}&select=game_id`).catch(() => []) : [],
    ]);
    game = g[0] || null;
    rounds = r;
    liveActive = lv.length > 0;
}

async function refresh() {
    try {
        await load();
        render();
    } catch (err) {
        console.error("Błąd wczytywania gry:", err);
        $("#game-root").innerHTML = '<div class="empty error">Nie udało się wczytać gry. Odśwież stronę.</div>';
    }
}

const live = () => game && game.status !== "finished";

// ---------- render ----------
function render() {
    if (!game) {
        $("#game-root").innerHTML = `<div class="empty">Nie ma takiej gry. <a href="${GAME.listPage}">Wróć do listy</a>.</div>`;
        $("#fab").hidden = true;
        return;
    }
    A = analyzeGame(game, rounds);
    document.title = `Gra #${game.game_number} – ${GAME.name} · BoardGameStats`;
    $("#game-title").textContent = `Gra #${game.game_number}`;
    $("#game-sub").innerHTML = [
        live() ? '<span class="pill live">W toku</span>' : '<span class="pill">Zakończona</span>',
        `<span>${game.players.length} ${plural(game.players.length, "gracz", "graczy", "graczy")}</span>`,
        `<span>${rounds.length} ${roundsWord(rounds.length)}</span>`,
        game.created_at ? `<span>${esc(dateLabel(game.created_at, true))}</span>` : "",
    ].join("");
    // ręczny wpis blokujemy, gdy trwa rozdanie na żywo – inaczej numery rozdań by się rozjechały
    $("#fab").hidden = !live() || liveActive;
    const canPlayLive = HAS_LIVE && live() && game.players.length >= 2 && game.players.length <= 4;
    const liveBtn = canPlayLive
        ? `<a class="btn live-btn" href="remik_na_zywo.html?id=${gameId}">🎮 ${liveActive ? "Wróć do gry na żywo" : "Graj na żywo na telefonach"}</a>`
        : "";

    const dealer = nextShuffler(game.players, rounds);
    const banner = live() && liveActive
        ? `<div class="banner is-live-play"><span class="banner-ico" aria-hidden="true">🎮</span><div><small>Trwa rozdanie na żywo</small><b>Dołącz na telefonie</b></div></div>`
        : live()
        ? `<div class="banner"><span class="banner-ico" aria-hidden="true">${GAME.icon}</span><div><small>${GAME.dealerNow}</small><b>${esc(dealer)}</b></div></div>`
        : `<div class="banner is-final"><span class="banner-ico" aria-hidden="true">🏆</span><div><small>${game.winner && game.winner !== "Remis" ? "Zwycięzca" : "Wynik"}</small><b>${esc(game.winner && game.winner !== "Remis" ? game.winner : "Remis")}</b></div></div>`;

    const maxAbs = Math.max(1, ...A.standings.map((s) => Math.abs(s.pts)));
    const standings = `
      <section class="card o-1">
        <h3>📊 Klasyfikacja</h3>
        <div class="standings">
          ${A.standings
              .map(
                  (st) => `
            <div class="stand ${st.rank === 1 && rounds.length ? "first" : ""}">
              <span class="stand-rank">${rounds.length ? medal(st.rank) : "–"}</span>
              <span class="stand-name"><b>${esc(st.name)}</b><small>${st.wins} ${plural(st.wins, ...GAME.roundWon)}${rounds.length ? ` · ${pct((st.wins / rounds.length) * 100)}` : ""}</small></span>
              <span class="stand-pts ${st.pts > 0 ? "pos" : st.pts < 0 ? "neg" : ""}">${signed(st.pts)}</span>
              <span class="stand-bar"><span style="width:${(Math.abs(st.pts) / maxAbs) * 100}%;${st.pts < 0 ? "background:var(--bad)" : ""}"></span></span>
            </div>`,
              )
              .join("")}
        </div>
      </section>`;

    const table = rounds.length
        ? `
      <section class="card o-2">
        <h3>🧾 ${GAME.roundsCap}</h3>
        <div class="rt-wrap">
          <table class="rtable">
            <thead><tr><th>#</th><th>${GAME.dealerShort}</th>${game.players.map((p) => `<th class="pl" title="${esc(p)}">${esc(p)}</th>`).join("")}${live() ? "<th></th>" : ""}</tr></thead>
            <tbody>
              ${A.results
                  .map(
                      (r) => `
                <tr>
                  <td class="n">${r.round.round_number}</td>
                  <td class="dl">${esc(r.shuffler || "")}</td>
                  ${game.players.map((p) => `<td class="${p === r.winner ? "win" : "lose"}">${p === r.winner ? `+${r.points[p]}` : signed(r.points[p])}</td>`).join("")}
                  ${live() ? `<td><button type="button" class="del" data-del-round="${r.round.id}" aria-label="Usuń: ${GAME.round[0]} ${r.round.round_number}">✕</button></td>` : ""}
                </tr>`,
                  )
                  .reverse()
                  .join("")}
            </tbody>
            <tfoot><tr><td colspan="2" style="text-align:left;font-size:12px;color:var(--muted)">SUMA</td>${game.players
                .map((p) => `<td class="${A.totals[p] > 0 ? "pos" : A.totals[p] < 0 ? "neg" : ""}">${signed(A.totals[p])}</td>`)
                .join("")}${live() ? "<td></td>" : ""}</tr></tfoot>
          </table>
        </div>
        <p class="note">Najnowsze na górze.</p>
      </section>`
        : `<section class="card o-2"><h3>🧾 ${GAME.roundsCap}</h3><p class="muted">Jeszcze nic nie zapisano. ${live() ? `Dodaj pierwsze przyciskiem „＋ ${GAME.roundCap}”.` : ""}</p></section>`;

    const charts = rounds.length
        ? `
      <section class="card o-3">
        <h3>📈 Przebieg gry</h3>
        <div class="chips" role="group" aria-label="Wykres" style="margin-bottom:10px">
          <button type="button" class="chip ${chartMode === "points" ? "is-on" : ""}" data-chart="points" aria-pressed="${chartMode === "points"}">Punkty</button>
          <button type="button" class="chip ${chartMode === "rank" ? "is-on" : ""}" data-chart="rank" aria-pressed="${chartMode === "rank"}">Miejsca</button>
        </div>
        <div class="chart-scroll"><div class="chart-box" id="chart-box" style="min-width:${Math.max(0, (rounds.length + 1) * 34)}px"><canvas id="chart" aria-label="Wykres przebiegu gry" role="img"></canvas></div></div>
        <div class="legend">${game.players
            .map((p, i) => `<span><i style="background:${PLAYER_COLORS[i % PLAYER_COLORS.length]}"></i>${esc(p)}</span>`)
            .join("")}</div>
      </section>`
        : "";

    const actions = `
      <section class="card o-5">
        <h3>⚙️ Gra</h3>
        <div class="game-actions-bar">
          ${
              live()
                  ? `<button type="button" class="btn btn-primary" id="finish-btn" ${rounds.length ? "" : "disabled"}>🏁 Zakończ grę</button>`
                  : `<button type="button" class="btn btn-ghost" id="resume-btn">🔄 Wznów grę</button>`
          }
          <button type="button" class="btn btn-danger" id="delete-game-btn">Usuń grę</button>
        </div>
        <p class="note">${live() ? `Zakończenie gry wyłoni zwycięzcę (punkty, potem ${GAME.roundWon[1]}).` : `Wznowienie usuwa zwycięzcę i pozwala grać dalej.`} Usuwanie wymaga hasła gry.</p>
      </section>`;

    $("#game-root").innerHTML = `
      ${banner}
      ${liveBtn}
      <div class="game-layout">
        <div class="col">${standings}${funFacts()}</div>
        <div class="col">${table}${charts}${actions}</div>
      </div>`;
    if (rounds.length) drawChart();
}

// Ciekawostki z tej gry
function funFacts() {
    const res = A.results.filter((r) => r.winner);
    if (res.length < 2) return "";
    const biggest = res.reduce((a, r) => (r.pot > a.pot ? r : a));
    const avgPot = res.reduce((a, r) => a + r.pot, 0) / res.length;
    const dealerWins = res.filter((r) => r.winner === r.shuffler).length;
    // najdłuższa seria wygranych rozdań z rzędu
    let best = { who: null, n: 0 };
    let cur = { who: null, n: 0 };
    res.forEach((r) => {
        cur = r.winner === cur.who ? { who: r.winner, n: cur.n + 1 } : { who: r.winner, n: 1 };
        if (cur.n > best.n) best = { ...cur };
    });
    // zmiany lidera
    let changes = 0;
    let leader = null;
    for (let i = 1; i < A.history[game.players[0]].length; i++) {
        const top = game.players.reduce((a, p) => (A.history[p][i] > A.history[a][i] ? p : a));
        const tied = game.players.filter((p) => A.history[p][i] === A.history[top][i]).length > 1;
        if (!tied && top !== leader) {
            if (leader) changes++;
            leader = top;
        }
    }
    const rows = [
        ["💰", "Największa pula", `${biggest.winner} · ${GAME.round[0]} ${biggest.round.round_number}`, `+${biggest.pot}`],
        ["🎲", "Średnia pula", `${GAME.round[0]}`, fmt(avgPot)],
        ["🔥", `Seria: ${GAME.roundWon[2]} z rzędu`, best.who || "–", `${best.n}×`],
        ["🔀", "Zmiany lidera", "w trakcie gry", `${changes}`],
        [GAME.icon, `${GAME.dealerNoun} wygrał`, `${dealerWins} z ${res.length} ${GAME.round[2]}`, pct((dealerWins / res.length) * 100)],
    ];
    return `
      <section class="card o-4">
        <h3>✨ Ciekawostki</h3>
        <div class="records">${rows
            .map(
                ([ico, label, who, val]) => `
          <div class="record"><span class="record-ico" aria-hidden="true">${ico}</span><span class="record-txt"><small>${esc(label)}</small><span>${esc(who)}</span></span><span class="record-val">${esc(val)}</span></div>`,
            )
            .join("")}</div>
      </section>`;
}

function drawChart() {
    if (typeof Chart === "undefined") return;
    const css = getComputedStyle(document.documentElement);
    Chart.defaults.color = css.getPropertyValue("--muted").trim() || "#9db3a7";
    Chart.defaults.font.family = css.getPropertyValue("--font").trim();
    const grid = "rgba(255,255,255,0.06)";
    const labels = ["start", ...rounds.map((r) => r.round_number)];
    const src = chartMode === "rank" ? A.rankHistory : A.history;
    const datasets = game.players.map((p, i) => {
        const c = PLAYER_COLORS[i % PLAYER_COLORS.length];
        return {
            label: p,
            data: src[p],
            borderColor: c,
            backgroundColor: c,
            borderWidth: 2.5,
            pointRadius: rounds.length > 25 ? 0 : 3,
            pointHoverRadius: 5,
            tension: chartMode === "rank" ? 0 : 0.25,
            stepped: chartMode === "rank" ? "middle" : false,
        };
    });
    if (chart) chart.destroy();
    chart = new Chart($("#chart"), {
        type: "line",
        data: { labels, datasets },
        options: {
            responsive: true,
            maintainAspectRatio: false,
            animation: { duration: 300 },
            interaction: { mode: "index", intersect: false },
            plugins: {
                legend: { display: false },
                tooltip: {
                    backgroundColor: "rgba(13,23,19,0.95)",
                    borderColor: "rgba(255,255,255,0.12)",
                    borderWidth: 1,
                    titleColor: "#eef6f1",
                    bodyColor: "#eef6f1",
                    padding: 10,
                    callbacks: {
                        title: (items) => (items[0].label === "start" ? "Start" : `${GAME.roundCap} ${items[0].label}`),
                        label: (ctx) => ` ${ctx.dataset.label}: ${chartMode === "rank" ? `${ctx.parsed.y}. miejsce` : signed(ctx.parsed.y)}`,
                    },
                    itemSort: (a, b) => (chartMode === "rank" ? a.parsed.y - b.parsed.y : b.parsed.y - a.parsed.y),
                },
            },
            scales: {
                x: { grid: { color: grid }, ticks: { maxRotation: 0, autoSkipPadding: 8 } },
                y:
                    chartMode === "rank"
                        ? { reverse: true, min: 1, max: game.players.length, ticks: { stepSize: 1, callback: (v) => `${v}.` }, grid: { color: grid } }
                        : {
                              grid: {
                                  color: (ctx) => (ctx.tick.value === 0 ? "rgba(255,255,255,0.35)" : grid),
                                  lineWidth: (ctx) => (ctx.tick.value === 0 ? 1.5 : 1),
                              },
                          },
            },
        },
    });
}

// ---------- nowe rozdanie ----------
function openRound() {
    if (!live()) return;
    outPlayer = "";
    const dealer = nextShuffler(game.players, rounds);
    $("#round-title").textContent = `${GAME.roundCap} ${rounds.length + 1}`;
    $("#round-dealer").innerHTML = `${GAME.dealer}: <b>${esc(dealer)}</b>`;
    $("#round-error").hidden = true;
    $("#round-rows").innerHTML = game.players
        .map(
            (p) => `
      <div class="rrow" data-row="${esc(p)}">
        <span class="rrow-name"><b>${esc(p)}</b><small>${signed(A.totals[p])} pkt</small></span>
        <button type="button" class="out-btn" data-out="${esc(p)}" aria-pressed="false">${GAME.out}</button>
        <input class="input" type="number" inputmode="numeric" min="1" placeholder="${GAME.unit}" aria-label="${GAME.unit} – ${esc(p)}" />
      </div>`,
        )
        .join("");
    updatePreview();
    openSheet("#round-sheet");
}

function readRound() {
    const cards = {};
    $$(".rrow").forEach((row) => {
        const p = row.dataset.row;
        cards[p] = p === outPlayer ? 0 : parseInt($(".input", row).value, 10) || 0;
    });
    return cards;
}

function updatePreview() {
    $("#round-error").hidden = true;
    $$(".rrow").forEach((row) => {
        const on = row.dataset.row === outPlayer;
        row.classList.toggle("is-out", on);
        $(".out-btn", row).setAttribute("aria-pressed", on);
        $(".out-btn", row).textContent = on ? `✓ ${GAME.out}` : GAME.out;
        const input = $(".input", row);
        input.disabled = on;
        if (on) input.value = "";
    });
    const cards = readRound();
    const pot = Object.entries(cards).reduce((a, [p, c]) => a + (p === outPlayer ? 0 : c), 0);
    $("#round-preview").innerHTML = outPlayer
        ? `<b>${esc(outPlayer)}</b> zgarnia <b>+${pot}</b> pkt`
        : GAME.outQ;
}

async function saveRound(ev) {
    ev.preventDefault();
    const err = $("#round-error");
    const show = (m) => {
        err.textContent = m;
        err.hidden = false;
        err.scrollIntoView({ block: "nearest", behavior: "smooth" });
    };
    if (!outPlayer) return show(`${GAME.outQ} Zaznacz zwycięzcę.`);
    const cards = readRound();
    const missing = game.players.filter((p) => p !== outPlayer && !(cards[p] > 0));
    if (missing.length) return show(`Wpisz liczbę ${GAME.unitGen}: ${missing.join(", ")} (więcej niż 0).`);

    const btn = $("#round-save");
    const label = btn.textContent;
    btn.disabled = true;
    btn.textContent = "Zapisywanie…";
    try {
        await load(); // świeże dane – ktoś mógł dodać rozdanie na innym telefonie
        if (!live()) throw new Error("Gra została zakończona.");
        const res = await fetch(`${SUPABASE_URL}/rest/v1/${GAME.roundsTable}`, {
            method: "POST",
            headers: sbHeaders({ Prefer: "return=minimal" }),
            body: JSON.stringify({
                game_id: gameId,
                round_number: rounds.length + 1,
                shuffler: nextShuffler(game.players, rounds),
                cards,
            }),
        });
        if (!res.ok) throw new Error((await res.text()) || res.statusText);
        closeSheet($("#round-sheet"));
        await refresh();
    } catch (e) {
        console.error(e);
        show(e.message || "Nie udało się zapisać.");
    } finally {
        btn.disabled = false;
        btn.textContent = label;
    }
}

// ---------- akcje gry ----------
async function setStatus(status, winner) {
    const res = await fetch(`${SUPABASE_URL}/rest/v1/${GAME.gamesTable}?id=eq.${gameId}`, {
        method: "PATCH",
        headers: sbHeaders({ Prefer: "return=minimal" }),
        body: JSON.stringify({ status, winner }),
    });
    if (!res.ok) alert("Nie udało się zmienić statusu gry.");
}
async function finishGame() {
    if (!rounds.length || !confirm("Zakończyć grę i wyłonić zwycięzcę?")) return;
    const st = A.standings;
    const winner = st.length > 1 && st[0].pts === st[1].pts && st[0].wins === st[1].wins ? "Remis" : st[0].name;
    await setStatus("finished", winner);
    await refresh();
}
async function resumeGame() {
    if (!confirm("Wznowić grę? Zwycięzca zostanie usunięty.")) return;
    await setStatus("ongoing", null);
    await refresh();
}
async function deleteRound(id) {
    if (!(await checkGamePassword(gameId))) return;
    const res = await fetch(`${SUPABASE_URL}/rest/v1/${GAME.roundsTable}?id=eq.${id}`, { method: "DELETE", headers: sbHeaders() });
    if (!res.ok) alert("Nie udało się usunąć.");
    await refresh();
}
async function deleteGame() {
    if (!confirm(`Usunąć całą grę #${game.game_number}? Tego nie da się cofnąć.`)) return;
    if (!(await checkGamePassword(gameId))) return;
    if (HAS_LIVE) await fetch(`${SUPABASE_URL}/rest/v1/remik_active_state?game_id=eq.${gameId}`, { method: "DELETE", headers: sbHeaders() }).catch(() => {});
    const res = await fetch(`${SUPABASE_URL}/rest/v1/${GAME.gamesTable}?id=eq.${gameId}`, { method: "DELETE", headers: sbHeaders() });
    if (!res.ok) return alert("Nie udało się usunąć gry.");
    location.href = GAME.listPage;
}

// ---------- zdarzenia ----------
document.addEventListener("click", (ev) => {
    const t = ev.target;
    if (t.closest("#fab")) return openRound();
    const out = t.closest("[data-out]");
    if (out) {
        outPlayer = outPlayer === out.dataset.out ? "" : out.dataset.out;
        updatePreview();
        if (outPlayer) $$(".rrow .input").find((i) => !i.disabled && !i.value)?.focus();
        return;
    }
    const ch = t.closest("[data-chart]");
    if (ch) {
        chartMode = ch.dataset.chart;
        $$("[data-chart]").forEach((b) => {
            b.classList.toggle("is-on", b.dataset.chart === chartMode);
            b.setAttribute("aria-pressed", b.dataset.chart === chartMode);
        });
        return drawChart();
    }
    const del = t.closest("[data-del-round]");
    if (del) return deleteRound(Number(del.dataset.delRound));
    if (t.closest("#finish-btn")) return finishGame();
    if (t.closest("#resume-btn")) return resumeGame();
    if (t.closest("#delete-game-btn")) return deleteGame();
});
document.addEventListener("input", (ev) => {
    if (ev.target.closest("#round-rows")) updatePreview();
});
document.addEventListener("focusin", (ev) => {
    if (ev.target.matches?.("#round-rows .input")) setTimeout(() => ev.target.select(), 0);
});
$("#round-form").addEventListener("submit", saveRound);

// odświeżanie: powrót do karty + zmiany na żywo z innych telefonów
document.addEventListener("visibilitychange", () => document.visibilityState === "visible" && refresh());
function setupRealtime() {
    if (!window.supabase?.createClient) return;
    const client = supabase.createClient(SUPABASE_URL, SUPABASE_KEY);
    let timer = null;
    const soon = () => {
        clearTimeout(timer);
        timer = setTimeout(refresh, 250);
    };
    const ch = client
        .channel(`${GAME.gamesTable}-${gameId}`)
        .on("postgres_changes", { event: "*", schema: "public", table: GAME.roundsTable, filter: `game_id=eq.${gameId}` }, soon)
        .on("postgres_changes", { event: "UPDATE", schema: "public", table: GAME.gamesTable, filter: `id=eq.${gameId}` }, soon);
    if (HAS_LIVE) ch.on("postgres_changes", { event: "*", schema: "public", table: "remik_active_state", filter: `game_id=eq.${gameId}` }, soon);
    ch.subscribe();
}

refresh();
setupRealtime();
