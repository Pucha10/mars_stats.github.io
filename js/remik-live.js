// Remik na żywo – ekran gry na telefonach (remik_na_zywo.html?id=...).
// Reguły: js/remik-live-engine.js (RemikEngine). Stan rozdania: tabela remik_active_state (sql/remik_active_state.sql).
// Po zejściu z ręki wynik trafia do remik_rounds jak przy ręcznym wpisie (liczba kart na ręce), więc statystyki działają bez zmian.
// Tura gracza (wykładanie, dokładanie, podmiana jokera) to szkic na jego telefonie – do bazy idzie dopiero po wyrzuceniu karty.
const E = window.RemikEngine;
const gameId = Number(new URLSearchParams(location.search).get("id"));
const PROFILE_KEY = `remik-profile-${gameId}`;
const SORT_KEY = "remik-live-sort";

let game = null;
let rounds = [];
let state = null; // wiersz remik_active_state
let me = localStorage.getItem(PROFILE_KEY);
let draft = null; // szkic bieżącej tury (tylko na telefonie gracza, który ma ruch)
let sel = []; // zaznaczone karty z ręki
let sortMode = localStorage.getItem(SORT_KEY) || "suit"; // suit | rank | custom (własny układ)
const SORT_LABEL = { suit: "kolor ↑", suitDesc: "kolor ↓", rank: "wartość ↑", rankDesc: "wartość ↓", custom: "własny" };
const SORT_NEXT = { suit: "suitDesc", suitDesc: "rank", rank: "rankDesc", rankDesc: "custom", custom: "suit" };
let lastDrawn = null;
let busy = false;
let modalKind = null;

if (!gameId) location.replace("remik_stats.html");
$("#back-link").href = `remik_detale.html?id=${gameId}`;

const players = () => (game ? game.players : []);
const myTurn = () => state && state.turn_player === me && state.phase !== "round_end";
const myPlay = () => myTurn() && state.phase === "play";

// ---------- baza ----------
const STATE_FIELDS = ["dealer", "turn_player", "phase", "hands", "deck", "discard", "melds", "opened", "drew", "winner", "next_meld", "round_saved"];
const pick = (s) => Object.fromEntries(STATE_FIELDS.map((k) => [k, s[k] ?? null]));

async function load() {
    const [g, r, st] = await Promise.all([
        sbFetchAll(`remik_games?id=eq.${gameId}&select=id,game_number,players,status`),
        sbFetchAll(`remik_rounds?game_id=eq.${gameId}&select=id,round_number,shuffler,cards&order=round_number.asc`),
        sbFetchAll(`remik_active_state?game_id=eq.${gameId}`),
    ]);
    game = g[0] || null;
    rounds = r;
    state = st[0] || null;
}

// Zapis z kontrolą wersji: jeśli ktoś zmienił stan w międzyczasie, nic nie nadpisujemy
async function saveState(next) {
    const res = await fetch(`${SUPABASE_URL}/rest/v1/remik_active_state?game_id=eq.${gameId}&version=eq.${state.version}`, {
        method: "PATCH",
        headers: sbHeaders({ Prefer: "return=representation" }),
        body: JSON.stringify({ ...pick(next), version: state.version + 1, updated_at: new Date().toISOString() }),
    });
    if (!res.ok) throw new Error((await res.text()) || res.statusText);
    const rows = await res.json();
    if (!rows.length) {
        await refresh();
        throw new Error("Stan gry zmienił się na innym telefonie – odświeżyłem planszę.");
    }
    state = rows[0];
    return state;
}

async function insertRound(st) {
    const number = rounds.length + 1;
    // ochrona przed podwójnym zapisem (np. dwa kliknięcia)
    const existing = await sbFetchAll(`remik_rounds?game_id=eq.${gameId}&round_number=eq.${number}&select=id`);
    if (!existing.length) {
        const res = await fetch(`${SUPABASE_URL}/rest/v1/remik_rounds`, {
            method: "POST",
            headers: sbHeaders({ Prefer: "return=minimal" }),
            body: JSON.stringify({ game_id: gameId, round_number: number, shuffler: st.dealer, cards: E.roundCards(st, players()) }),
        });
        if (!res.ok) throw new Error((await res.text()) || res.statusText);
    }
    await saveState({ ...state, round_saved: true });
}

// ---------- akcje ----------
async function run(fn) {
    if (busy) return;
    busy = true;
    try {
        await fn();
    } catch (err) {
        console.error(err);
        toast(err.message || "Coś poszło nie tak.");
    } finally {
        busy = false;
        render();
    }
}

function dealCards() {
    return run(async () => {
        const dealer = nextShuffler(players(), rounds);
        const st = E.deal(players(), dealer);
        const res = await fetch(`${SUPABASE_URL}/rest/v1/remik_active_state`, {
            method: "POST",
            headers: sbHeaders({ Prefer: "return=representation" }),
            body: JSON.stringify({ game_id: gameId, version: 0, ...pick({ ...st, round_saved: false }) }),
        });
        if (!res.ok) {
            await refresh();
            if (state) return; // ktoś rozdał chwilę wcześniej
            throw new Error((await res.text()) || res.statusText);
        }
        state = (await res.json())[0];
        sel = [];
    });
}

function drawDeck() {
    return run(async () => {
        const r = E.drawFromDeck(state, me);
        lastDrawn = r.card;
        sel = [];
        await saveState(r.state);
    });
}
function drawDiscard() {
    if (!state.opened.includes(me) && !confirm("Nie masz jeszcze wyłożenia. Kartę ze stosu weźmiesz tylko wtedy, gdy w tej turze zejdziesz z ręki – inaczej oddasz ją na stos i stracisz turę. Wziąć?"))
        return;
    return run(async () => {
        const r = E.drawFromDiscard(state, me);
        lastDrawn = r.card;
        sel = [];
        await saveState(r.state);
    });
}
function returnDiscard() {
    return run(async () => {
        draft = null;
        lastDrawn = null;
        sel = [];
        await saveState(E.returnDiscard(state, me, players()));
    });
}

// Wynik akcji szkicu: zwykła zmiana albo wybór wariantu (grupa / sekwens, as nisko / wysoko)
// Historia ruchów w turze – do cofania po jednym kroku
const snapshot = (d) => JSON.parse(JSON.stringify({ hand: d.hand, melds: d.melds, newIds: d.newIds, nextId: d.nextId }));
function applyDraft(fn, describe) {
    try {
        const snap = snapshot(draft);
        const res = fn(null);
        if (res && res.ok) draft.history.push(snap);
        if (res && res.choose) {
            return openChoice(
                "Jak ułożyć te karty?",
                res.choose.map((o, i) => ({ label: describe(o), act: () => applyDraft(() => fn(i), describe) })),
            );
        }
        sel = [];
    } catch (err) {
        toast(err.message);
    }
    render();
}
const optLabel = (o) => `${o.type === "run" ? "Sekwens" : "Grupa"} ${E.meldText(o)} · ${o.points} pkt`;

function meldSelected() {
    if (sel.length < 3) return toast("Zaznacz co najmniej 3 karty.");
    const cards = sel.slice();
    applyDraft((choice) => E.draftMeld(draft, cards, choice), optLabel);
}

function tapMeld(id) {
    if (!myPlay()) return;
    if (!sel.length) return toast("Najpierw zaznacz karty z ręki, które chcesz dołożyć.");
    const cards = sel.slice();
    if (!draft.newIds.includes(id) && !E.canTouchTable(draft))
        return toast(`Do układów na stole dokładasz dopiero po swoim wyłożeniu (min. ${E.OPEN_MIN} pkt i czysty sekwens).`);
    const acts = E.tableActions(draft, id, cards);
    const add = () => applyDraft((choice) => E.draftAdd(draft, id, cards, choice), optLabel);
    const swap = () => applyDraft(() => E.draftSwap(draft, id, cards[0]), optLabel);
    if (!acts.length) return toast("Tych kart nie da się dołożyć do tego układu.");
    if (acts.length === 1) return acts[0] === "add" ? add() : swap();
    openChoice("Co zrobić z tą kartą?", [
        { label: "Dołóż do układu", act: add },
        { label: "Podmień jokera (joker wraca do ręki)", act: swap },
    ]);
}

function discardSelected() {
    if (sel.length !== 1) return toast("Zaznacz dokładnie 1 kartę do wyrzucenia.");
    const card = sel[0];
    return run(async () => {
        const next = E.finishTurn(state, draft, card, players());
        await saveState(next);
        sel = [];
        draft = null;
        lastDrawn = null;
        if (next.phase === "round_end") {
            await refreshRounds();
            await insertRound(state);
            await refreshRounds();
        }
    });
}

// Cofnij ostatni ruch w tej turze (wyłożenie, dołożenie, podmianę jokera, zmianę kierunku)
function undoStep() {
    const snap = draft && draft.history.pop();
    if (snap) Object.assign(draft, snap);
    sel = [];
    render();
}
// Cofnij wszystko z tej tury
function undoDraft() {
    draft = null;
    sel = [];
    render();
}

function saveResult() {
    return run(async () => {
        await refreshRounds();
        await insertRound(state);
        await refreshRounds();
    });
}
function nextRound() {
    return run(async () => {
        if (!state.round_saved) throw new Error("Najpierw zapisz wynik rozdania.");
        await fetch(`${SUPABASE_URL}/rest/v1/remik_active_state?game_id=eq.${gameId}&version=eq.${state.version}`, {
            method: "DELETE",
            headers: sbHeaders(),
        });
        closeModal();
        await refresh(false);
    });
}
async function refreshRounds() {
    rounds = await sbFetchAll(`remik_rounds?game_id=eq.${gameId}&select=id,round_number,shuffler,cards&order=round_number.asc`);
}

// ---------- render ----------
const RED = { H: true, D: true };
function cardHTML(c, { cls = "", attrs = "", playsAs = null } = {}) {
    if (E.isJoker(c)) {
        const as = playsAs ? `<small>${esc(playsAs)}</small>` : "";
        return `<span class="pc joker ${cls}" ${attrs}><b>★</b><i>Joker</i>${as}</span>`;
    }
    const p = E.parse(c);
    return `<span class="pc ${RED[p.suit] ? "red" : ""} ${cls}" ${attrs}><b>${p.rank}</b><i>${E.SUIT_SYMBOL[p.suit]}</i></span>`;
}

function render() {
    if (drag && drag.active) return; // nie przebudowujemy ręki w trakcie przeciągania
    if (!game) {
        $("#rl-status").innerHTML = 'Nie ma takiej gry. <a href="remik_stats.html">Wróć do listy</a>.';
        return;
    }
    if (game.players.length < 2 || game.players.length > 4) {
        $("#rl-status").textContent = "Gra na żywo działa dla 2–4 graczy.";
        return;
    }
    if (!me || !game.players.includes(me)) return openProfile();

    if (myPlay()) {
        if (!draft || draft.version !== state.version) {
            draft = E.startDraft(state, me);
            draft.version = state.version;
            draft.history = [];
        }
    } else draft = null;

    const hand = draft ? draft.hand : (state && state.hands[me]) || [];
    sel = sel.filter((c) => hand.includes(c));
    renderOpps();
    renderStatus();
    renderTable();
    renderPiles();
    renderActions();
    renderMe();
    renderHand(hand);
    updateSeen(); // pamięć widzianych kart do analizy – zbierana przez całe rozdanie
    if (modalKind === "analysis") openAnalysis(); // otwarta analiza aktualizuje się na bieżąco
    if (state && state.phase === "round_end") openRoundEnd();
    else if (modalKind === "round_end") closeModal();
}

function orderFromMe() {
    const ps = players();
    const i = ps.indexOf(me);
    return [...ps.slice(i + 1), ...ps.slice(0, i)];
}

function renderOpps() {
    $("#rl-opps").innerHTML = orderFromMe()
        .map((p) => {
            const n = state ? (state.hands[p] || []).length : 0;
            const turn = state && state.turn_player === p && state.phase !== "round_end";
            const opened = state && state.opened.includes(p);
            return `<div class="rl-opp ${turn ? "is-turn" : ""}">
                <b>${turn ? "▶ " : ""}${esc(p)}${state && state.dealer === p ? " 🃏" : ""}</b>
                <small>${state ? `${n} ${plural(n, "karta", "karty", "kart")}` : "—"}${opened ? " · ✓ po wyłożeniu" : ""}</small>
            </div>`;
        })
        .join("");
}

function renderStatus() {
    let html;
    if (game.status === "finished") html = "Gra jest zakończona. Wznów ją w tabeli, żeby grać dalej.";
    else if (!state) html = `Rozdaje <b>${esc(nextShuffler(players(), rounds))}</b>. Gdy wszyscy są gotowi, rozdaj karty.`;
    else if (state.phase === "round_end") html = `<b>${esc(state.winner)}</b> wygrywa rozdanie!`;
    else if (myTurn()) {
        if (state.phase === "draw") html = "<b>Twoja tura</b> – dobierz kartę z talii albo ze stosu.";
        else if (!state.drew && state.dealer === me && !state.discard.length)
            html = "<b>Zaczynasz</b> (15 kart) – wykładaj, a na koniec zaznacz 1 kartę i wyrzuć.";
        else html = "<b>Twoja tura</b> – wykładaj i dokładaj, a na koniec zaznacz 1 kartę i wyrzuć.";
    } else html = `Tura: <b>${esc(state.turn_player)}</b> ${state.phase === "draw" ? "dobiera" : "gra"}…`;
    $("#rl-status").innerHTML = html;
}

function renderTable() {
    const box = $("#rl-table");
    if (!state) {
        const last = rounds[rounds.length - 1];
        const lastWinner = last ? Object.keys(last.cards || {}).find((p) => Number(last.cards[p]) === 0) : null;
        box.innerHTML = `
            <div class="rl-panel">
                <h3>Rozdanie ${rounds.length + 1}</h3>
                <p>Każdy dostaje 14 kart, rozdający (<b>${esc(nextShuffler(players(), rounds))}</b>) 15 i zaczyna.</p>
                ${lastWinner ? `<p class="muted small">Poprzednie rozdanie wygrywa: <b>${esc(lastWinner)}</b>.</p>` : ""}
                ${game.status !== "finished" ? `<button type="button" class="btn btn-primary rl-wide" data-act="deal">🃏 Rozdaj karty</button>` : ""}
            </div>`;
        return;
    }
    const melds = draft ? draft.melds : state.melds;
    if (!melds.length) {
        box.innerHTML = `<p class="rl-empty">Na stole nie ma jeszcze układów.</p>`;
        return;
    }
    const can = myPlay() && sel.length;
    box.innerHTML = melds
        .map((m) => {
            const isNew = draft && draft.newIds.includes(m.id);
            const fits = can && E.tableActions(draft, m.id, sel).length;
            const cards = E.displayItems(m)
                .map((it) => cardHTML(it.c, { cls: "mini", playsAs: E.isJoker(it.c) ? `${E.rankName(it.r)}${m.type === "run" ? E.SUIT_SYMBOL[m.suit] : ""}` : null }))
                .join("");
            // właściciel sekwensu może w swojej turze odwrócić kolejność (rosnąco / malejąco)
            const flip =
                myPlay() && m.type === "run" && m.owner === me
                    ? `<button type="button" class="rl-flip" data-flip="${m.id}" aria-label="Zmień kolejność sekwensu: teraz ${m.desc ? "malejąco" : "rosnąco"}">${m.desc ? "↓" : "↑"}</button>`
                    : "";
            // punkty pokazujemy tylko przy własnym pierwszym wyłożeniu (liczą się do 51)
            const pts = isNew && !draft.openedBefore ? `<span class="rl-meld-pts">${E.meldPoints(m)}</span>` : "";
            return `<div role="button" class="rl-meld ${isNew ? "is-new" : ""} ${fits ? "fits" : ""}" data-meld="${m.id}" ${myPlay() ? 'tabindex="0"' : ""} aria-label="${esc(m.owner)}: ${esc(E.meldText(m))}">
                <span class="rl-meld-head"><b>${esc(m.owner)}</b>${flip}${pts}</span>
                <span class="rl-meld-cards">${cards}</span>
            </div>`;
        })
        .join("");
}

function renderPiles() {
    const box = $("#rl-piles");
    if (!state || state.phase === "round_end") {
        box.innerHTML = "";
        return;
    }
    const canDraw = myTurn() && state.phase === "draw";
    const top = state.discard[state.discard.length - 1];
    box.innerHTML = `
        <button type="button" class="rl-pile ${canDraw ? "can" : ""}" data-act="draw-deck" ${canDraw ? "" : "disabled"}>
            <span class="pc back"></span><span><b>Talia</b><small>${state.deck.length} ${plural(state.deck.length, "karta", "karty", "kart")}</small></span>
        </button>
        <button type="button" class="rl-pile ${canDraw && top ? "can" : ""}" data-act="draw-discard" ${canDraw && top ? "" : "disabled"}>
            ${top ? cardHTML(top) : '<span class="pc empty"></span>'}<span><b>Stos</b><small>${state.discard.length ? `${state.discard.length} ${plural(state.discard.length, "karta", "karty", "kart")}` : "pusty"}</small></span>
        </button>`;
}

function renderActions() {
    const box = $("#rl-actions");
    if (!myPlay()) {
        box.innerHTML = "";
        return;
    }
    const dirty = draft.newIds.length || draft.hand.length !== state.hands[me].length || draft.hand.some((c) => !state.hands[me].includes(c)) ||
        JSON.stringify(draft.melds) !== JSON.stringify(state.melds);
    const tookDiscard = state.drew && state.drew.from === "discard";
    const canReturn = tookDiscard && !dirty;
    const takenOnTable = tookDiscard && draft.melds.some((m) => m.items.some((it) => it.c === state.drew.card));
    let info = "";
    if (!draft.openedBefore) {
        const pts = E.draftPoints(draft);
        const clean = E.newMelds(draft).some(E.isClean);
        info = draft.newIds.length
            ? `<p class="rl-open ${E.openingOk(draft) ? "ok" : ""}">Wyłożenie: <b>${pts}</b> / ${E.OPEN_MIN} pkt · czysty sekwens ${clean ? "✓" : "✗"}</p>`
            : `<p class="rl-open">Pierwsze wyłożenie: min. ${E.OPEN_MIN} pkt i czysty sekwens.</p>`;
    }
    if (state.drew && state.drew.from === "discard" && !draft.openedBefore)
        info += `<p class="rl-open warn">Wziąłeś kartę ze stosu – musisz zejść w tej turze, inaczej oddajesz ją i tracisz turę.</p>`;
    else if (tookDiscard && !takenOnTable)
        info += `<p class="rl-open warn">Kartę ze stosu (${esc(E.label(state.drew.card))}) musisz w tej turze wyłożyć albo dołożyć, inaczej oddajesz ją i tracisz turę.</p>`;
    box.innerHTML = `
        ${info}
        <div class="rl-btns">
            <button type="button" class="btn btn-primary" data-act="meld" ${sel.length >= 3 ? "" : "disabled"}>Wyłóż${sel.length >= 3 ? ` (${sel.length})` : ""}</button>
            <button type="button" class="btn rl-discard" data-act="discard" ${sel.length === 1 ? "" : "disabled"}>Wyrzuć</button>
            ${draft.history.length ? `<button type="button" class="btn btn-ghost" data-act="undo-step">↶ Cofnij</button>` : ""}
            ${draft.history.length > 1 ? `<button type="button" class="btn btn-ghost" data-act="undo">↶↶ Cofnij wszystko</button>` : ""}
            ${canReturn ? `<button type="button" class="btn btn-ghost" data-act="return">Oddaj na stos (tracisz turę)</button>` : ""}
        </div>
        ${sel.length && (draft.melds.length) ? `<p class="rl-hint">Stuknij układ na stole, żeby dołożyć kartę albo podmienić jokera.</p>` : ""}`;
}

function renderMe() {
    if (!state) {
        $("#rl-me").innerHTML = `<span>Ty: <b>${esc(me)}</b></span><button type="button" class="rl-link" data-act="profile">zmień</button>`;
        return;
    }
    const n = (draft ? draft.hand : state.hands[me] || []).length;
    $("#rl-me").innerHTML = `
        <span>Ty: <b>${esc(me)}</b> · ${n} ${plural(n, "karta", "karty", "kart")}${state.opened.includes(me) ? " · ✓ wyłożone" : ""}</span>
        <span class="rl-me-tools">
            ${sel.length >= 2 ? `<button type="button" class="rl-link" data-act="gather">Zbierz razem</button>` : ""}
            <button type="button" class="rl-link" data-act="sort">Układ: ${SORT_LABEL[sortMode] || SORT_LABEL.suit}</button>
            <button type="button" class="rl-link" data-act="profile">zmień</button>
        </span>`;
}

// ---------- własny układ ręki (zapamiętany na tym telefonie) ----------
const orderKey = () => `remik-live-order-${gameId}-${me}`;
function loadOrder() {
    try {
        return JSON.parse(localStorage.getItem(orderKey())) || [];
    } catch (_) {
        return [];
    }
}
function saveOrder(order) {
    localStorage.setItem(orderKey(), JSON.stringify(order));
}
const currentHand = () => (draft ? draft.hand : (state && state.hands[me]) || []);
// Kolejność kart na ekranie; w trybie własnym nowe karty (np. dobrana, joker ze stołu) trafiają na koniec
function handOrder(hand) {
    if (sortMode !== "custom") return E.sortHand(hand, sortMode);
    const saved = loadOrder().filter((c) => hand.includes(c));
    return [...saved, ...hand.filter((c) => !saved.includes(c))];
}
function setCustomOrder(order) {
    sortMode = "custom";
    localStorage.setItem(SORT_KEY, sortMode);
    saveOrder(order);
}
// Zaznaczone karty obok siebie (w kolejności zaznaczania), w miejscu pierwszej z nich
function gatherSelected() {
    const order = handOrder(currentHand());
    const at = Math.min(...sel.map((c) => order.indexOf(c)));
    const rest = order.filter((c) => !sel.includes(c));
    const before = order.slice(0, at).filter((c) => !sel.includes(c)).length;
    rest.splice(before, 0, ...sel);
    setCustomOrder(rest);
    render();
}
function moveCard(card, target, after) {
    const order = handOrder(currentHand()).filter((c) => c !== card);
    let i = order.indexOf(target);
    if (i < 0) i = order.length;
    else if (after) i++;
    order.splice(i, 0, card);
    setCustomOrder(order);
}

function renderHand(hand) {
    const sorted = handOrder(hand);
    $("#rl-hand").innerHTML = sorted
        .map((c) =>
            cardHTML(c, {
                cls: `${sel.includes(c) ? "is-sel" : ""} ${c === lastDrawn || (myPlay() && state.drew && state.drew.card === c) ? "is-drawn" : ""}`,
                attrs: `role="button" tabindex="0" data-card="${c}" aria-pressed="${sel.includes(c)}" aria-label="${esc(E.label(c))}"`,
            }),
        )
        .join("");
}

// ---------- okna ----------
function openModal(kind, title, body) {
    modalKind = kind;
    $("#rl-modal-title").textContent = title;
    $("#rl-modal-body").innerHTML = body;
    $("#rl-modal").hidden = false;
}
function closeModal() {
    modalKind = null;
    $("#rl-modal").hidden = true;
}
let choiceActs = [];
function openChoice(title, options) {
    choiceActs = options.map((o) => o.act);
    openModal(
        "choice",
        title,
        `<div class="rl-choices">${options
            .map((o, i) => `<button type="button" class="btn btn-ghost" data-choice="${i}">${esc(o.label)}</button>`)
            .join("")}<button type="button" class="rl-link" data-act="close">Anuluj</button></div>`,
    );
}
function openProfile() {
    openModal(
        "profile",
        "Kim jesteś na tym telefonie?",
        `<div class="rl-choices">${game.players
            .map((p) => `<button type="button" class="btn ${p === me ? "btn-primary" : "btn-ghost"}" data-who="${esc(p)}">${esc(p)}</button>`)
            .join("")}</div>
        <p class="muted small">Wybór zapamiętamy na tym telefonie. Karty innych graczy są ukryte.</p>`,
    );
}
function openRoundEnd() {
    const cards = E.roundCards(state, players());
    const pot = Object.values(cards).reduce((a, b) => a + b, 0);
    const rows = players()
        .map((p) => {
            const n = cards[p];
            const pts = p === state.winner ? `+${pot}` : `−${n}`;
            return `<div class="rl-res ${p === state.winner ? "win" : ""}"><span>${esc(p)}</span><span>${p === state.winner ? "0 kart" : `${n} ${plural(n, "karta", "karty", "kart")}`}</span><b>${pts}</b></div>`;
        })
        .join("");
    openModal(
        "round_end",
        `🏆 ${state.winner} wygrywa rozdanie!`,
        `${rows}
        <div class="rl-choices">
            ${state.round_saved
                ? `<button type="button" class="btn btn-primary" data-act="next">▶ Następne rozdanie</button>`
                : `<button type="button" class="btn btn-primary" data-act="save">💾 Zapisz wynik</button>`}
            <a class="btn btn-ghost" href="remik_detale.html?id=${gameId}">Tabela i statystyki</a>
        </div>`,
    );
}
function openRules() {
    openModal(
        "rules",
        "Zasady remika",
        `<ul class="rl-rules">
            <li>2 talie + 2 jokery. Każdy ma 14 kart, rozdający 15 i zaczyna od razu (bez dobierania).</li>
            <li>Tura: dobierz kartę z talii albo ze stosu → wykładaj / dokładaj → wyrzuć 1 kartę.</li>
            <li><b>Sekwens</b>: min. 3 kolejne karty w jednym kolorze (A-2-3 i Q-K-A tak, K-A-2 nie). <b>Grupa</b>: 3–4 karty tej samej wartości w różnych kolorach.</li>
            <li>Jokery zastępują dowolną kartę, może ich być kilka w układzie (min. 1 prawdziwa karta).</li>
            <li><b>Pierwsze wyłożenie</b>: min. 51 pkt i co najmniej jeden czysty sekwens (bez jokera). As 10 (w A-2-3 = 1), figury 10, reszta wg oczek, joker jak karta, którą zastępuje.</li>
            <li>Ze stosu przed wyłożeniem tylko wtedy, gdy w tej turze schodzisz z ręki. Kartę wziętą ze stosu trzeba w tej samej turze wyłożyć albo dołożyć – nie można jej zatrzymać na ręce. Jeśli się nie da, oddajesz ją na stos i tracisz turę.</li>
            <li>Po wyłożeniu dokładasz do wszystkich układów i podmieniasz jokery. W grupie jokera zabierasz dopiero, gdy leżą 4 karty (np. D♥ D♦ D♠ + joker → D♣). Układów nie wolno przekładać.</li>
            <li>Ostatnią kartę trzeba wyrzucić. Kto zejdzie, dostaje sumę kart rywali; reszta traci tyle, ile ma kart.</li>
            <li>Gdy skończy się talia, tasujemy stos (bez wierzchniej karty).</li>
        </ul>
        <div class="rl-choices"><button type="button" class="btn btn-primary" data-act="close">OK</button></div>
        ${state && state.hands[me] && state.phase !== "round_end" ? `<button type="button" class="rl-secret" data-act="analysis">analiza</button>` : ""}`,
    );
}

// Ukryta analiza (przycisk na dole „Zasad”): szansa (%), że następna karta z talii to dana karta.
// Liczona tylko z tego, co widział ten gracz: jego ręka, stół i stos – także karty, które leżały na stosie
// wcześniej, a potem zabrał je rywal (pamięć na tym telefonie, osobno dla każdego rozdania).
const seenKey = () => `remik-live-seen-${gameId}-${me}`;
function updateSeen() {
    if (!state || !state.hands[me]) return null;
    let mem = null;
    try {
        mem = JSON.parse(localStorage.getItem(seenKey()));
    } catch (_) {}
    const round = rounds.length + 1;
    // nowe rozdanie albo stos przetasowany z powrotem do talii → widziane karty znów mogą być w talii
    if (!mem || mem.round !== round || mem.dealer !== state.dealer || state.deck.length > mem.deck)
        mem = { round, dealer: state.dealer, deck: state.deck.length, cards: [] };
    const visible = [...state.hands[me], ...state.discard, ...state.melds.flatMap((m) => m.items.map((it) => it.c))];
    mem.deck = state.deck.length;
    mem.cards = [...new Set([...mem.cards, ...visible])];
    try {
        localStorage.setItem(seenKey(), JSON.stringify(mem));
    } catch (_) {}
    return mem;
}
let anSel = []; // karty zaznaczone w analizie (np. "5H", "X") – łączna szansa
function openAnalysis() {
    if (!state || !state.hands[me] || state.phase === "round_end") return closeModal();
    const mem = updateSeen();
    const hand = draft ? draft.hand : state.hands[me];
    const melds = draft ? draft.melds : state.melds;
    const known = [...(mem ? mem.cards : []), ...hand, ...state.discard, ...melds.flatMap((m) => m.items.map((it) => it.c))];
    const { unknown, left } = E.cardOdds(known);
    const fmt = (n) => (n && unknown ? ((100 * n) / unknown).toFixed(1).replace(".", ",") : "–");
    const SUIT_NAMES = { S: "♠", H: "♥", C: "♣", D: "♦" };
    const rows = ["S", "H", "C", "D"]
        .map(
            (s) => `<tr><th class="${s === "H" || s === "D" ? "red" : ""}">${SUIT_NAMES[s]}</th>${E.RANKS.map((r) => {
                const n = left[r + s];
                return `<td class="n${n}${anSel.includes(r + s) ? " is-pick" : ""}" data-an="${r + s}">${fmt(n)}</td>`;
            }).join("")}</tr>`,
        )
        .join("");
    openModal(
        "analysis",
        "Analiza",
        `<div class="rl-an-wrap"><table class="rl-an">
            <thead><tr><th></th>${E.RANKS.map((r) => `<th>${r}</th>`).join("")}</tr></thead>
            <tbody>${rows}</tbody>
        </table></div>
        <p class="rl-an-joker"><span class="rl-an-jk${anSel.includes("X") ? " is-pick" : ""}" data-an="X">Joker <b class="n${left.X}">${fmt(left.X)}</b></span></p>
        ${anSummary(left, unknown)}
        <div class="rl-choices"><button type="button" class="btn btn-primary" data-act="close">Zamknij</button></div>`,
    );
}

// Łączna szansa dla zaznaczonych kart: w najbliższym dobraniu i w kilku kolejnych
function anSummary(left, unknown) {
    if (!anSel.length) return `<p class="rl-an-hint">stuknij karty, żeby policzyć łączną szansę</p>`;
    const good = anSel.reduce((a, k) => a + (left[k] || 0), 0);
    const pc = (draws) => (100 * E.chanceWithin(good, unknown, draws)).toFixed(1).replace(".", ",");
    const names = anSel
        .map((k) => (k === "X" ? "Joker" : `${k.slice(0, -1)}${E.SUIT_SYMBOL[k.slice(-1)]}`))
        .join(" ");
    return `<div class="rl-an-sum">
        <div class="rl-an-picked"><b>${esc(names)}</b><button type="button" class="rl-link" data-act="an-clear">wyczyść</button></div>
        <div class="rl-an-odds">
            <span><small>1 dobranie</small><b>${pc(1)}%</b></span>
            <span><small>3</small><b>${pc(3)}%</b></span>
            <span><small>5</small><b>${pc(5)}%</b></span>
            <span><small>10</small><b>${pc(10)}%</b></span>
        </div>
    </div>`;
}

let toastTimer = null;
function toast(msg) {
    const t = $("#rl-toast");
    t.textContent = msg;
    t.hidden = false;
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => (t.hidden = true), 3800);
}

// ---------- zdarzenia ----------
document.addEventListener("click", (ev) => {
    const t = ev.target;
    const card = t.closest("#rl-hand [data-card]");
    if (card && suppressClick) {
        suppressClick = false;
        return;
    }
    if (card) {
        const c = card.dataset.card;
        sel = sel.includes(c) ? sel.filter((x) => x !== c) : [...sel, c];
        return render();
    }
    const flip = t.closest("[data-flip]");
    if (flip) {
        try {
            const snap = snapshot(draft);
            E.draftFlipRun(draft, Number(flip.dataset.flip));
            draft.history.push(snap);
        } catch (err) {
            toast(err.message);
        }
        return render();
    }
    const an = t.closest("[data-an]");
    if (an) {
        const k = an.dataset.an;
        anSel = anSel.includes(k) ? anSel.filter((x) => x !== k) : [...anSel, k];
        return openAnalysis();
    }
    const meld = t.closest("[data-meld]");
    if (meld) return tapMeld(Number(meld.dataset.meld));
    const ch = t.closest("[data-choice]");
    if (ch) {
        const act = choiceActs[Number(ch.dataset.choice)];
        closeModal();
        return act && act();
    }
    const who = t.closest("[data-who]");
    if (who) {
        me = who.dataset.who;
        localStorage.setItem(PROFILE_KEY, me);
        sel = [];
        draft = null;
        closeModal();
        return render();
    }
    if (t.closest("[data-open='rules']")) return openRules();
    const a = t.closest("[data-act]");
    if (!a) return;
    const act = a.dataset.act;
    if (act === "deal") return dealCards();
    if (act === "draw-deck") return drawDeck();
    if (act === "draw-discard") return drawDiscard();
    if (act === "meld") return meldSelected();
    if (act === "discard") return discardSelected();
    if (act === "undo") return undoDraft();
    if (act === "undo-step") return undoStep();
    if (act === "return") {
        if (!confirm("Karta wróci na stos, a Ty tracisz tę turę (bez dobierania z talii). Oddać?")) return;
        return returnDiscard();
    }
    if (act === "save") return saveResult();
    if (act === "next") return nextRound();
    if (act === "close") return closeModal();
    if (act === "analysis") return openAnalysis();
    if (act === "an-clear") {
        anSel = [];
        return openAnalysis();
    }
    if (act === "profile") return openProfile();
    if (act === "gather") return gatherSelected();
    if (act === "sort") {
        // kolor ↑ → kolor ↓ → wartość ↑ → wartość ↓ → własny; przy przejściu na własny startujemy z tego, co jest na ekranie
        const next = SORT_NEXT[sortMode] || "suit";
        if (next === "custom") saveOrder(handOrder(currentHand()));
        sortMode = next;
        localStorage.setItem(SORT_KEY, sortMode);
        if (sortMode === "custom") toast("Własny układ: przeciągnij kartę na nowe miejsce albo zaznacz kilka i stuknij „Zbierz razem”.");
        return render();
    }
});
// ---------- przeciąganie kart w ręce ----------
let drag = null;
let suppressClick = false;
const handEl = $("#rl-hand");
handEl.addEventListener("pointerdown", (ev) => {
    const el = ev.target.closest("[data-card]");
    if (!el || (ev.pointerType === "mouse" && ev.button !== 0)) return;
    drag = { el, card: el.dataset.card, x: ev.clientX, y: ev.clientY, active: false, id: ev.pointerId };
});
handEl.addEventListener("pointermove", (ev) => {
    if (!drag || ev.pointerId !== drag.id) return;
    const dx = ev.clientX - drag.x;
    const dy = ev.clientY - drag.y;
    if (!drag.active) {
        if (Math.hypot(dx, dy) < 10) return;
        drag.active = true;
        drag.el.classList.add("is-drag");
        try {
            handEl.setPointerCapture(ev.pointerId);
        } catch (_) {}
    }
    ev.preventDefault();
    drag.el.style.transform = `translate(${dx}px, ${dy}px) scale(1.08)`;
    // podświetlenie miejsca upuszczenia
    handEl.querySelectorAll(".drop-before,.drop-after").forEach((n) => n.classList.remove("drop-before", "drop-after"));
    const tgt = dropTarget(ev);
    if (tgt) tgt.el.classList.add(tgt.after ? "drop-after" : "drop-before");
});
function dropTarget(ev) {
    drag.el.style.visibility = "hidden";
    const under = document.elementFromPoint(ev.clientX, ev.clientY);
    drag.el.style.visibility = "";
    const el = under && under.closest("#rl-hand [data-card]");
    if (!el || el === drag.el) return null;
    const r = el.getBoundingClientRect();
    return { el, card: el.dataset.card, after: ev.clientX > r.left + r.width / 2 };
}
function endDrag(ev, cancel) {
    if (!drag || ev.pointerId !== drag.id) return;
    const d = drag;
    if (d.active) {
        const tgt = cancel ? null : dropTarget(ev);
        drag = null;
        suppressClick = true;
        setTimeout(() => (suppressClick = false), 400);
        if (tgt) moveCard(d.card, tgt.card, tgt.after);
        render();
    } else drag = null;
}
handEl.addEventListener("pointerup", (ev) => endDrag(ev, false));
handEl.addEventListener("pointercancel", (ev) => endDrag(ev, true));

document.addEventListener("keydown", (ev) => {
    if ((ev.key === "Enter" || ev.key === " ") && ev.target.matches?.("#rl-hand [data-card], .rl-meld[data-meld]")) {
        ev.preventDefault();
        ev.target.click();
    }
    if (ev.key === "Escape" && modalKind && modalKind !== "profile" && modalKind !== "round_end") closeModal();
});

// ---------- odświeżanie ----------
async function refresh(doRender = true) {
    try {
        await load();
    } catch (err) {
        console.error("Błąd wczytywania gry:", err);
        $("#rl-status").textContent = String(err.message || "").includes("remik_active_state")
            ? "Brakuje tabeli remik_active_state w bazie – uruchom sql/remik_active_state.sql w Supabase."
            : "Nie udało się wczytać gry. Odśwież stronę.";
        return;
    }
    if (doRender) render();
}
let soonTimer = null;
const soon = () => {
    clearTimeout(soonTimer);
    soonTimer = setTimeout(() => !busy && refresh(), 150);
};
function setupRealtime() {
    if (!window.supabase?.createClient) return;
    const client = supabase.createClient(SUPABASE_URL, SUPABASE_KEY);
    client
        .channel(`remik-live-${gameId}`)
        .on("postgres_changes", { event: "*", schema: "public", table: "remik_active_state", filter: `game_id=eq.${gameId}` }, soon)
        .on("postgres_changes", { event: "*", schema: "public", table: "remik_rounds", filter: `game_id=eq.${gameId}` }, soon)
        .subscribe();
}
// Zapas na wypadek zerwanego połączenia na żywo: co kilka sekund sprawdzamy tylko wersję stanu
setInterval(async () => {
    if (document.visibilityState !== "visible" || busy || !game) return;
    try {
        const rows = await sbFetchAll(`remik_active_state?game_id=eq.${gameId}&select=version`);
        const v = rows[0] ? rows[0].version : null;
        if (v !== (state ? state.version : null)) refresh();
    } catch (_) {}
}, 6000);
document.addEventListener("visibilitychange", () => document.visibilityState === "visible" && refresh());

refresh();
setupRealtime();
