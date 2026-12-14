// Tysiąc – ekran jednej gry (tysiac_detale.html?id=...): tabela, wpis ręczny, wykres, wejście do gry na żywo
const gameId = Number(new URLSearchParams(location.search).get("id"));
let game = null;
let rounds = [];
let A = null;
let liveActive = false; // trwa rozdanie na żywo (tysiac_active_state)
let chart = null;
let bidder = "";
let bomber = "";

if (!gameId) location.replace("tysiac.html");

async function load() {
    const [g, r, live] = await Promise.all([
        sbFetchAll(`tysiac_games?id=eq.${gameId}&select=id,game_number,players,status,winner,created_at,password_plain`),
        sbFetchAll(`tysiac_rounds?game_id=eq.${gameId}&select=id,game_id,round_number,shuffler,bid_winner,bid_amount,scores&order=round_number.asc`),
        sbFetchAll(`tysiac_active_state?game_id=eq.${gameId}&select=game_id`).catch(() => []),
    ]);
    game = g[0] || null;
    rounds = r;
    liveActive = live.length > 0;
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

const ongoing = () => game && game.status !== "finished";
const canPlayLive = () => ongoing() && game.players.length >= 2 && game.players.length <= 4;

// ---------- render ----------
function render() {
    if (!game) {
        $("#game-root").innerHTML = '<div class="empty">Nie ma takiej gry. <a href="tysiac.html">Wróć do listy</a>.</div>';
        $("#fab").hidden = true;
        return;
    }
    A = analyzeTysiac(game, rounds);
    document.title = `Gra #${game.game_number} – Tysiąc · BoardGameStats`;
    $("#game-title").textContent = `Gra #${game.game_number}`;
    $("#game-sub").innerHTML = [
        ongoing() ? '<span class="pill live">W toku</span>' : '<span class="pill">Zakończona</span>',
        liveActive && ongoing() ? '<span class="pill bomb">● Rozdanie na żywo</span>' : "",
        `<span>${game.players.length} ${plural(game.players.length, "gracz", "graczy", "graczy")}</span>`,
        `<span>${rounds.length} ${plural(rounds.length, "rozdanie", "rozdania", "rozdań")}</span>`,
        game.created_at ? `<span>${esc(dateLabel(game.created_at, true))}</span>` : "",
    ].join("");
    // ręczny wpis blokujemy, gdy trwa rozdanie na żywo – inaczej numery rozdań by się rozjechały
    $("#fab").hidden = !ongoing() || liveActive;

    const dealer = tShuffler(game.players, rounds);
    const musik = tMusik(game.players, rounds);
    let banner;
    if (!ongoing()) {
        const w = game.winner && game.winner !== "Remis" ? game.winner : null;
        banner = `<div class="banner is-final"><span class="banner-ico" aria-hidden="true">🏆</span><div><small>${w ? "Zwycięzca" : "Wynik"}</small><b>${esc(w || "Remis")}</b>${w ? ` <span class="muted">· ${A.totals[w] ?? 0} pkt</span>` : ""}</div></div>`;
    } else if (liveActive) {
        banner = `<div class="banner is-live-play"><span class="banner-ico" aria-hidden="true">🎮</span><div><small>Trwa rozdanie na żywo</small><b>Dołącz na telefonie</b></div></div>`;
    } else {
        banner = `<div class="banner"><span class="banner-ico" aria-hidden="true">🃏</span><div class="duo" style="flex:1"><div><small>Rozdaje</small><b>${esc(dealer)}</b></div><div><small>Na musiku</small><b>${esc(musik)}</b></div></div></div>`;
    }
    const liveBtn = canPlayLive()
        ? `<a class="btn live-btn" href="tysiac_gra.html?id=${gameId}">🎮 ${liveActive ? "Wróć do gry na żywo" : "Graj na żywo na telefonach"}</a>`
        : "";

    const standings = `
      <section class="card o-1">
        <h3>📊 Klasyfikacja</h3>
        <div class="standings">
          ${A.standings
              .map(
                  (st) => `
            <div class="stand ${st.rank === 1 && rounds.length ? "first" : ""}">
              <span class="stand-rank">${rounds.length ? medal(st.rank) : "–"}</span>
              <span class="stand-name"><b>${esc(st.name)}</b><small>${st.made} ugr. ${plural(st.made, "kontrakt", "kontrakty", "kontraktów")}${A.bombs[st.name] ? " · 💣 użyta" : ""}${ongoing() && st.pts < GOAL ? ` · do ${GOAL}: ${GOAL - st.pts}` : ""}</small></span>
              <span class="stand-pts ${st.pts > 0 ? "pos" : st.pts < 0 ? "neg" : ""}">${signed(st.pts).replace("+", "")}</span>
              <span class="stand-bar"><span style="width:${Math.max(0, Math.min(100, (st.pts / GOAL) * 100))}%"></span></span>
            </div>`,
              )
              .join("")}
        </div>
        <p class="note">Pasek pokazuje drogę do ${GOAL} punktów. Od 800 pkt nie dostaje się punktów w cudzym rozdaniu.</p>
      </section>`;

    const table = rounds.length
        ? `
      <section class="card o-2">
        <h3>🧾 Rozdania</h3>
        <div class="rt-wrap">
          <table class="rtable">
            <thead><tr><th>#</th><th>Gra</th>${game.players.map((p) => `<th class="pl" title="${esc(p)}">${esc(p)}</th>`).join("")}${ongoing() ? "<th></th>" : ""}</tr></thead>
            <tbody>
              ${A.results
                  .map((r) => {
                      const bid = r.bomb
                          ? `<span class="ko">💣 ${esc(r.bomb)}</span>`
                          : r.bidder
                            ? `${esc(r.bidder)} <b>${r.amount}</b> <span class="${r.ok ? "ok" : "ko"}">${r.ok ? "✓" : "✗"}</span>`
                            : "–";
                      const cells = game.players
                          .map((p) => {
                              const v = r.scores[p];
                              if (v === BOMB) return '<td class="bomb">💣</td>';
                              const n = tNum(v);
                              const cls = [n > 0 ? "pos" : n < 0 ? "neg" : "zero", p === r.bidder ? "mine" : ""].join(" ");
                              return `<td class="${cls}">${n > 0 ? `+${n}` : signed(n)}</td>`;
                          })
                          .join("");
                      return `<tr><td class="n">${r.round.round_number}</td><td class="bid">${bid}</td>${cells}${ongoing() ? `<td><button type="button" class="del" data-del-round="${r.round.id}" aria-label="Usuń rozdanie ${r.round.round_number}">✕</button></td>` : ""}</tr>`;
                  })
                  .reverse()
                  .join("")}
            </tbody>
            <tfoot><tr><td colspan="2" style="text-align:left;font-size:12px;color:var(--muted)">SUMA</td>${game.players
                .map((p) => `<td class="${A.totals[p] > 0 ? "pos" : A.totals[p] < 0 ? "neg" : ""}">${A.totals[p]}</td>`)
                .join("")}${ongoing() ? "<td></td>" : ""}</tr></tfoot>
          </table>
        </div>
        <p class="note">Najnowsze rozdanie na górze. ✓ ugrany kontrakt, ✗ spalony.</p>
      </section>`
        : `<section class="card o-2"><h3>🧾 Rozdania</h3><p class="muted">Jeszcze żadnego rozdania.${ongoing() ? " Zagraj na żywo albo wpisz rozdanie ręcznie." : ""}</p></section>`;

    const charts = rounds.length
        ? `
      <section class="card o-3">
        <h3>📈 Droga do ${GOAL}</h3>
        <div class="chart-scroll"><div class="chart-box" style="min-width:${Math.max(0, (rounds.length + 1) * 34)}px"><canvas id="chart" role="img" aria-label="Wykres punktów w trakcie gry"></canvas></div></div>
        <div class="legend">${game.players.map((p, i) => `<span><i style="background:${PLAYER_COLORS[(i + 1) % PLAYER_COLORS.length]}"></i>${esc(p)}</span>`).join("")}</div>
      </section>`
        : "";

    const actions = `
      <section class="card o-5">
        <h3>⚙️ Gra</h3>
        <div class="game-actions-bar">
          ${
              ongoing()
                  ? `<button type="button" class="btn btn-primary" id="finish-btn" ${rounds.length ? "" : "disabled"}>🏁 Zakończ grę</button>`
                  : `<button type="button" class="btn btn-ghost" id="resume-btn">🔄 Wznów grę</button>`
          }
          <button type="button" class="btn btn-danger" id="delete-game-btn">Usuń grę</button>
        </div>
        <p class="note">${ongoing() ? `Gra kończy się sama, gdy ktoś dobije do ${GOAL}. Możesz ją też zakończyć ręcznie (wygrywa ten z największą liczbą punktów).` : "Wznowienie usuwa zwycięzcę i pozwala grać dalej."}${game.password_plain ? " Usuwanie wymaga hasła gry." : ""}</p>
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

function funFacts() {
    const bids = A.results.filter((r) => r.bidder);
    if (!bids.length) return "";
    const ok = bids.filter((r) => r.ok);
    const best = ok.length ? ok.reduce((a, r) => (r.amount > a.amount ? r : a)) : null;
    const fails = bids.filter((r) => !r.ok);
    const bombs = A.results.filter((r) => r.bomb);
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
        ["👑", "Najwyższy ugrany kontrakt", best ? `${best.bidder} · rozd. ${best.round.round_number}` : "jeszcze żaden", best ? `${best.amount}` : "–"],
        ["📢", "Średni kontrakt", `${bids.length} ${plural(bids.length, "licytacja", "licytacje", "licytacji")}`, fmt(bids.reduce((a, r) => a + r.amount, 0) / bids.length, 0)],
        ["💥", "Spalone kontrakty", fails.length ? fails.map((r) => `${r.bidder} ${r.amount}`).slice(-3).join(", ") : "ani jednego", `${fails.length}`],
        ["💣", "Bomby", bombs.length ? bombs.map((r) => r.bomb).join(", ") : "nikt nie rzucił", `${bombs.length}`],
        ["🔀", "Zmiany lidera", "w trakcie gry", `${changes}`],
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
    Chart.defaults.color = css.getPropertyValue("--muted").trim() || "#c0aab2";
    Chart.defaults.font.family = css.getPropertyValue("--font").trim();
    const grid = "rgba(255,255,255,0.06)";
    const goalLine = {
        id: "goalLine",
        beforeDatasetsDraw(c) {
            const { ctx, chartArea, scales } = c;
            const y = scales.y.getPixelForValue(GOAL);
            if (y < chartArea.top || y > chartArea.bottom) return;
            ctx.save();
            ctx.setLineDash([6, 6]);
            ctx.strokeStyle = "rgba(242,182,50,0.8)";
            ctx.lineWidth = 1.5;
            ctx.beginPath();
            ctx.moveTo(chartArea.left, y);
            ctx.lineTo(chartArea.right, y);
            ctx.stroke();
            ctx.setLineDash([]);
            ctx.fillStyle = "rgba(242,182,50,0.95)";
            ctx.font = "700 11px " + Chart.defaults.font.family;
            ctx.fillText(`🏆 ${GOAL}`, chartArea.left + 6, y - 6);
            ctx.restore();
        },
    };
    const datasets = game.players.map((p, i) => {
        const c = PLAYER_COLORS[(i + 1) % PLAYER_COLORS.length];
        return {
            label: p,
            data: A.history[p],
            borderColor: c,
            backgroundColor: c,
            borderWidth: 2.5,
            pointRadius: rounds.length > 25 ? 0 : 3,
            pointHoverRadius: 5,
            tension: 0.25,
        };
    });
    if (chart) chart.destroy();
    chart = new Chart($("#chart"), {
        type: "line",
        data: { labels: ["start", ...rounds.map((r) => r.round_number)], datasets },
        plugins: [goalLine],
        options: {
            responsive: true,
            maintainAspectRatio: false,
            animation: { duration: 300 },
            interaction: { mode: "index", intersect: false },
            plugins: {
                legend: { display: false },
                tooltip: {
                    backgroundColor: "rgba(23,15,19,0.95)",
                    borderColor: "rgba(255,255,255,0.12)",
                    borderWidth: 1,
                    padding: 10,
                    callbacks: {
                        title: (items) => (items[0].label === "start" ? "Start" : `Rozdanie ${items[0].label}`),
                        label: (ctx) => ` ${ctx.dataset.label}: ${ctx.parsed.y}`,
                    },
                    itemSort: (a, b) => b.parsed.y - a.parsed.y,
                },
            },
            scales: {
                x: { grid: { color: grid }, ticks: { maxRotation: 0, autoSkipPadding: 8 } },
                y: {
                    suggestedMax: GOAL,
                    grid: {
                        color: (ctx) => (ctx.tick.value === 0 ? "rgba(255,255,255,0.35)" : grid),
                        lineWidth: (ctx) => (ctx.tick.value === 0 ? 1.5 : 1),
                    },
                },
            },
        },
    });
}

// ---------- wpis ręczny ----------
function bombUsed(p) {
    return (A.bombs[p] || 0) > 0;
}

function openRound() {
    if (!ongoing() || liveActive) return;
    const dealer = tShuffler(game.players, rounds);
    bidder = tMusik(game.players, rounds); // domyślnie gracz na musiku – jak dotąd
    bomber = "";
    $("#round-title").textContent = `Rozdanie ${rounds.length + 1}`;
    $("#round-dealer").innerHTML = `Rozdaje: <b>${esc(dealer)}</b> · na musiku: <b>${esc(tMusik(game.players, rounds))}</b>`;
    $("#bid-amount").value = 100;
    $("#quick-bids").innerHTML = [100, 110, 120, 140, 160, 200]
        .map((v) => `<button type="button" class="chip" data-bid="${v}">${v}</button>`)
        .join("");
    $("#round-rows").innerHTML = game.players
        .map(
            (p) => `
      <div class="prow" data-row="${esc(p)}">
        <span class="prow-name"><b>${esc(p)}</b><small><span class="info">${A.totals[p]} pkt</span> <span class="res"></span></small></span>
        <input class="input" type="number" inputmode="numeric" min="0" placeholder="pkt" aria-label="Ugrane punkty – ${esc(p)}" />
      </div>`,
        )
        .join("");
    $("#round-error").hidden = true;
    renderRoundForm();
    openSheet("#round-sheet");
}

function computeScores() {
    if (bomber) return Object.fromEntries(game.players.map((p) => [p, p === bomber ? BOMB : 0]));
    const amount = parseInt($("#bid-amount").value, 10) || 0;
    const out = {};
    const notes = {};
    $$(".prow").forEach((row) => {
        const p = row.dataset.row;
        const raw = parseInt($(".input", row).value, 10) || 0;
        if (p === bidder) {
            out[p] = raw >= amount ? amount : -amount;
        } else {
            let v = tRound(raw);
            if ((A.totals[p] || 0) >= 800 && v > 0) {
                v = 0;
                notes[p] = "blokada 800";
            }
            out[p] = v;
        }
    });
    return { scores: out, notes };
}

function renderRoundForm() {
    $("#round-body").classList.toggle("is-bomb", !!bomber);
    $("#bidder-chips").innerHTML = game.players
        .map(
            (p) =>
                `<button type="button" class="chip ${p === bidder && !bomber ? "is-on" : ""}" data-bidder="${esc(p)}" aria-pressed="${p === bidder}" ${bomber ? "disabled" : ""}>${esc(p)}</button>`,
        )
        .join("");
    $("#bomb-chips").innerHTML = game.players
        .map((p) => {
            const used = bombUsed(p);
            return `<button type="button" class="chip ${p === bomber ? "is-on" : ""}" data-bomber="${esc(p)}" aria-pressed="${p === bomber}" ${used ? "disabled" : ""}>💣 ${esc(p)}${used ? " (użyta)" : ""}</button>`;
        })
        .join("");
    const amount = parseInt($("#bid-amount").value, 10) || 0;
    $$("#quick-bids [data-bid]").forEach((b) => b.classList.toggle("is-on", Number(b.dataset.bid) === amount));
    if (bomber) {
        $$(".prow").forEach((row) => {
            row.classList.remove("is-bidder");
            $(".res", row).innerHTML = row.dataset.row === bomber ? '<span class="neg">💣 bomba</span>' : "→ 0";
        });
        return;
    }
    const { scores, notes } = computeScores();
    $$(".prow").forEach((row) => {
        const p = row.dataset.row;
        const input = $(".input", row);
        row.classList.toggle("is-bidder", p === bidder);
        input.placeholder = p === bidder ? "ugrane" : "pkt";
        const v = scores[p];
        const filled = input.value !== "";
        $(".res", row).innerHTML = filled
            ? `→ <span class="${v > 0 ? "pos" : v < 0 ? "neg" : ""}">${v > 0 ? `+${v}` : signed(v)}</span>${notes[p] ? ` (${notes[p]})` : ""}`
            : p === bidder
              ? `· gra za ${amount}`
              : (A.totals[p] || 0) >= 800
                ? "· ≥800"
                : "";
    });
}

async function saveRound(ev) {
    ev.preventDefault();
    const err = $("#round-error");
    const show = (m) => {
        err.textContent = m;
        err.hidden = false;
        err.scrollIntoView({ block: "nearest", behavior: "smooth" });
    };
    const amount = parseInt($("#bid-amount").value, 10) || 0;
    let body;
    if (bomber) {
        if (bombUsed(bomber)) return show(`${bomber} już użył(a) bomby w tej grze.`);
        if (!confirm(`${bomber} rzuca bombę – rozdanie bez punktów. Zapisać?`)) return;
        body = { bid_winner: null, bid_amount: null, scores: computeScores() };
    } else {
        if (!bidder) return show("Zaznacz, kto gra.");
        if (amount < 100 || amount % 10) return show("Kontrakt musi być co najmniej 100 i dzielić się przez 10.");
        const empty = $$(".prow").filter((r) => $(".input", r).value === "").map((r) => r.dataset.row);
        if (empty.length) return show(`Wpisz punkty: ${empty.join(", ")} (może być 0).`);
        body = { bid_winner: bidder, bid_amount: amount, scores: computeScores().scores };
    }
    const btn = $("#round-save");
    btn.disabled = true;
    btn.textContent = "Zapisywanie…";
    try {
        await load();
        if (!ongoing()) throw new Error("Gra została zakończona.");
        if (liveActive) throw new Error("Trwa rozdanie na żywo – dokończ je w grze na żywo.");
        const res = await fetch(`${SUPABASE_URL}/rest/v1/tysiac_rounds`, {
            method: "POST",
            headers: sbHeaders({ Prefer: "return=minimal" }),
            body: JSON.stringify({
                game_id: gameId,
                round_number: rounds.length + 1,
                shuffler: tShuffler(game.players, rounds),
                ...body,
            }),
        });
        if (!res.ok) throw new Error((await res.text()) || res.statusText);
        closeSheet($("#round-sheet"));
        await refresh();
        // ktoś dobił do 1000? (jak w grze na żywo – gra kończy się sama)
        const top = A.standings[0];
        if (top && top.pts >= GOAL && ongoing()) {
            await setStatus("finished", top.name);
            alert(`🏆 ${top.name} ma ${top.pts} pkt i wygrywa grę!`);
        }
    } catch (e) {
        console.error(e);
        show(e.message || "Nie udało się zapisać rozdania.");
    } finally {
        btn.disabled = false;
        btn.textContent = "Zapisz rozdanie";
    }
}

// ---------- akcje gry ----------
async function setStatus(status, winner) {
    const res = await fetch(`${SUPABASE_URL}/rest/v1/tysiac_games?id=eq.${gameId}`, {
        method: "PATCH",
        headers: sbHeaders({ Prefer: "return=minimal" }),
        body: JSON.stringify({ status, winner }),
    });
    if (!res.ok) alert("Nie udało się zmienić statusu gry.");
    await refresh();
}
async function checkPassword() {
    if (!game.password_plain) return true;
    const pass = prompt("Podaj hasło gry:");
    if (pass == null) return false;
    if (pass !== game.password_plain) {
        alert("Niepoprawne hasło!");
        return false;
    }
    return true;
}
async function finishGame() {
    if (!rounds.length || !confirm("Zakończyć grę i wyłonić zwycięzcę?")) return;
    await setStatus("finished", tWinnerOf(A));
}
async function resumeGame() {
    if (!confirm("Wznowić grę? Zwycięzca zostanie usunięty.")) return;
    await setStatus("ongoing", null);
}
async function deleteRound(id) {
    if (liveActive) return alert("Trwa rozdanie na żywo – nie usuwaj teraz rozdań.");
    if (!(await checkPassword())) return;
    if (!confirm("Usunąć to rozdanie? Punkty zostaną przeliczone.")) return;
    const res = await fetch(`${SUPABASE_URL}/rest/v1/tysiac_rounds?id=eq.${id}`, { method: "DELETE", headers: sbHeaders() });
    if (!res.ok) alert("Nie udało się usunąć rozdania.");
    await refresh();
}
async function deleteGame() {
    if (!(await checkPassword())) return;
    if (!confirm(`Usunąć całą grę #${game.game_number}? Wszystkie rozdania zostaną skasowane.`)) return;
    const res = await fetch(`${SUPABASE_URL}/rest/v1/tysiac_games?id=eq.${gameId}`, { method: "DELETE", headers: sbHeaders() });
    if (!res.ok) return alert("Nie udało się usunąć gry.");
    location.href = "tysiac.html";
}

// ---------- zdarzenia ----------
document.addEventListener("click", (ev) => {
    const t = ev.target;
    if (t.closest("#fab")) return openRound();
    const b = t.closest("[data-bidder]");
    if (b) {
        bidder = b.dataset.bidder;
        return renderRoundForm();
    }
    const bo = t.closest("[data-bomber]");
    if (bo) {
        bomber = bomber === bo.dataset.bomber ? "" : bo.dataset.bomber;
        return renderRoundForm();
    }
    const step = t.closest("[data-bid-step]");
    if (step) {
        const v = (parseInt($("#bid-amount").value, 10) || 100) + Number(step.dataset.bidStep);
        $("#bid-amount").value = Math.max(100, v);
        return renderRoundForm();
    }
    const q = t.closest("[data-bid]");
    if (q) {
        $("#bid-amount").value = q.dataset.bid;
        return renderRoundForm();
    }
    const del = t.closest("[data-del-round]");
    if (del) return deleteRound(Number(del.dataset.delRound));
    if (t.closest("#finish-btn")) return finishGame();
    if (t.closest("#resume-btn")) return resumeGame();
    if (t.closest("#delete-game-btn")) return deleteGame();
});
document.addEventListener("input", (ev) => {
    if (ev.target.closest("#round-form")) {
        $("#round-error").hidden = true;
        renderRoundForm();
    }
});
document.addEventListener("focusin", (ev) => {
    if (ev.target.matches?.("#round-rows .input, #bid-amount")) setTimeout(() => ev.target.select(), 0);
});
$("#round-form").addEventListener("submit", saveRound);

document.addEventListener("visibilitychange", () => document.visibilityState === "visible" && refresh());
function setupRealtime() {
    if (!window.supabase?.createClient) return;
    const client = supabase.createClient(SUPABASE_URL, SUPABASE_KEY);
    let timer = null;
    const soon = () => {
        clearTimeout(timer);
        timer = setTimeout(refresh, 250);
    };
    client
        .channel(`tysiac-game-${gameId}`)
        .on("postgres_changes", { event: "*", schema: "public", table: "tysiac_rounds", filter: `game_id=eq.${gameId}` }, soon)
        .on("postgres_changes", { event: "UPDATE", schema: "public", table: "tysiac_games", filter: `id=eq.${gameId}` }, soon)
        .on("postgres_changes", { event: "*", schema: "public", table: "tysiac_active_state", filter: `game_id=eq.${gameId}` }, soon)
        .subscribe();
}

refresh();
setupRealtime();
