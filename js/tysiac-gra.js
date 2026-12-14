const urlParams = new URLSearchParams(window.location.search);
const gameId = urlParams.get("id");
let currentPlayers = [];
let gamePassword = "";
let viewerName = localStorage.getItem(`tysiac-profile-${gameId}`); // Kim jest użytkownik na tym telefonie
let activeState = null;
let currentRoundsCount = 0;
let totals = {}; // Suma punktów ze wszystkich poprzednich rund
let pointsChartInstance = null; // Instancja wykresu punktowego
let chosenFinalBid = 100;

// Zmienne globalne do sterowania kolejką, odrzucaniem kart i bombami
let nextShuffler = "";
let nextMusik = "";
let bombsUsedInGame = {};
let selectedDiscards = []; // Zmienna zadeklarowana globalnie

if (!gameId) {
    alert("Nie znaleziono ID gry!");
    window.location.href = "tysiac.html";
}

document.getElementById("back-to-details-link").href =
    `tysiac_detale.html?id=${gameId}`;

document.addEventListener("DOMContentLoaded", () => {
    initGame();
    setupRealtimeListener();
});

async function initGame() {
    const game = await getGameHeader(gameId);
    if (!game) return;

    currentPlayers = game.players;
    gamePassword = game.password_plain;

    // 1. Gra na żywo: 2, 3 lub 4 graczy
    if (currentPlayers.length < 2 || currentPlayers.length > 4) {
        document.getElementById("table-area-content").innerHTML = `
            <div class="board-status-message">
                <h3 style="color:#d93025;">Brak obsługi</h3>
                <p>Wirtualna rozgrywka na telefonach obsługuje gry dla 2, 3 lub 4 graczy.</p>
                <a href="tysiac_detale.html?id=${gameId}" class="btn-primary" style="display:inline-block; text-decoration:none;">Wróć do tabeli</a>
            </div>
        `;
        return;
    }

    // 2. Logowanie profilu
    if (!viewerName) {
        askWhoIsPlaying();
        return;
    }

    document.getElementById("my-profile-label").innerText =
        `Zalogowany jako: ${viewerName}`;

    // 3. Pobranie rund i zliczenie zużytych bomb oraz sumy punktów (totals)
    const rounds = await getGameRounds(gameId);
    currentRoundsCount = rounds.length;

    bombsUsedInGame = {};
    currentPlayers.forEach((p) => (bombsUsedInGame[p] = false));
    rounds.forEach((r) => {
        currentPlayers.forEach((p) => {
            if (r.scores[p] === "BOMBA") bombsUsedInGame[p] = true;
        });
    });

    calculateTotals(game.players, rounds);
    if (game.status === "finished") {
        showEndGameScreen(game.winner);
        return;
    }
    if (game.status === "ongoing") {
        let automaticWinner = null;
        let maxScore = 999;

        for (const [player, score] of Object.entries(totals)) {
            if (score >= 1000 && score > maxScore) {
                maxScore = score;
                automaticWinner = player;
            }
        }

        if (automaticWinner) {
            await autoFinishGame(automaticWinner);
            return;
        }
    }

    // Ustalamy kolejnego rozdającego i musika wewnętrznie w JS
    nextShuffler = calculateNextShuffler(game.players, rounds);
    nextMusik = calculateNextMusik(game.players, rounds);

    // 4. Pobranie aktywnego wirtualnego stanu gry z bazy
    activeState = await getActiveGameState(gameId);

    if (!activeState) {
        renderSetupOrWaitingScreen(game);
    } else {
        // Sprawdzamy czy gra została automatycznie zakończona przez przekroczenie 1000 pkt
        if (game.status === "finished") {
            showEndGameScreen(game.winner);
            return;
        }

        // Automatyczny finisz, jeśli ktoś przekroczy 1000 punktów po podliczeniu totals
        if (game.status === "ongoing") {
            let automaticWinner = null;
            let maxScore = 999;

            for (const [player, score] of Object.entries(totals)) {
                if (score >= 1000 && score > maxScore) {
                    maxScore = score;
                    automaticWinner = player;
                }
            }

            if (automaticWinner) {
                await autoFinishGame(automaticWinner);
                return;
            }
        }

        renderGamePlay();
    }
}

async function getGameHeader(id) {
    const resp = await fetch(
        `${SUPABASE_URL}/rest/v1/tysiac_games?id=eq.${id}`,
        {
            headers: {
                apikey: SUPABASE_KEY,
                Authorization: `Bearer ${SUPABASE_KEY}`,
            },
        },
    );
    const data = await resp.json();
    return data[0];
}

async function getGameRounds(id) {
    const resp = await fetch(
        `${SUPABASE_URL}/rest/v1/tysiac_rounds?game_id=eq.${id}&order=round_number.asc`,
        {
            headers: {
                apikey: SUPABASE_KEY,
                Authorization: `Bearer ${SUPABASE_KEY}`,
            },
        },
    );
    return await resp.json();
}

async function getActiveGameState(id) {
    const resp = await fetch(
        `${SUPABASE_URL}/rest/v1/tysiac_active_state?game_id=eq.${id}`,
        {
            headers: {
                apikey: SUPABASE_KEY,
                Authorization: `Bearer ${SUPABASE_KEY}`,
            },
        },
    );
    const data = await resp.json();
    return data[0];
}

function askWhoIsPlaying() {
    const overlay = document.createElement("div");
    overlay.id = "profile-select-overlay";
    overlay.className = "modal";
    // Każdy telefon wybiera, którym graczem jest (zapamiętane w tej przeglądarce dla tej gry)
    const buttons = currentPlayers
        .map((p) => `<button type="button" class="who-btn" data-who="${String(p).replace(/"/g, "&quot;")}">${String(p).replace(/</g, "&lt;")}</button>`)
        .join("");
    overlay.innerHTML = `
        <div class="modal-content" style="text-align: center;">
            <h2 style="margin-top: 0;">Kim jesteś?</h2>
            <p style="margin: 0; color: #6b5961;">Wybierz swojego gracza w tej grze na tym telefonie:</p>
            <div class="who-list">${buttons}</div>
            <select id="profile-select-dropdown" hidden>
                ${currentPlayers.map((p) => `<option value="${String(p).replace(/"/g, "&quot;")}"></option>`).join("")}
            </select>
        </div>
    `;
    overlay.addEventListener("click", (ev) => {
        const btn = ev.target.closest("[data-who]");
        if (!btn) return;
        document.getElementById("profile-select-dropdown").value = btn.dataset.who;
        saveViewerProfile();
    });
    document.body.appendChild(overlay);
}

function saveViewerProfile() {
    const sel = document.getElementById("profile-select-dropdown").value;
    if (sel) {
        localStorage.setItem(`tysiac-profile-${gameId}`, sel);
        viewerName = sel;
        document.getElementById("profile-select-overlay").remove();
        initGame();
    }
}

// ---------- 2 / 3 / 4 graczy ----------
// 2 graczy: po 10 kart, 2 musiki po 2 karty, licytant odrzuca 2 karty.
// 3 graczy: po 7 kart, musik 3 karty, licytant oddaje po 1 karcie każdemu rywalowi (wszyscy mają po 8).
// 4 graczy: rozdający pauzuje i dostaje punkty z musika (meldunek + 50 za asa), reszta jak przy 3.
const CARD_VALUES = { A: 11, 10: 10, K: 4, Q: 3, J: 2, 9: 0 };
const CARD_STRENGTH = { A: 5, 10: 4, K: 3, Q: 2, J: 1, 9: 0 };
const MELD_VALUES = { H: 100, D: 80, C: 60, S: 40 };
const SUIT_SYMBOLS = { H: "♥", D: "♦", C: "♣", S: "♠" };

const escH = (s) =>
    String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]);
const isMultiGame = () => currentPlayers.length >= 3;

// Gracze biorący udział w rozdaniu (przy 4 osobach rozdający pauzuje)
function playersInRound(dealer) {
    return currentPlayers.length === 4 ? currentPlayers.filter((p) => p !== dealer) : currentPlayers.slice();
}
function roundPlayers() {
    return playersInRound(activeState ? activeState.dealer : nextShuffler);
}

// Następny gracz (zgodnie z kolejnością w grze) spośród dozwolonych
function nextPlayer(from, allowed) {
    const n = currentPlayers.length;
    const i = currentPlayers.indexOf(from);
    for (let k = 1; k <= n; k++) {
        const p = currentPlayers[(i + k) % n];
        if (allowed.includes(p)) return p;
    }
    return null;
}

// Rywale licytanta w kolejności po nim – dostają oddawane karty (gra 3–4 osobowa)
function giveTargets(bidder) {
    const others = roundPlayers().filter((p) => p !== bidder);
    const out = [];
    let cur = bidder;
    while (out.length < others.length) {
        cur = nextPlayer(cur, others);
        out.push(cur);
    }
    return out;
}

// Licytacja zapisywana w tricks_history jako wpisy {type: "bid" | "pass"}; lewy mają pole cards
const trickEntries = (state) => ((state && state.tricks_history) || []).filter((t) => Array.isArray(t.cards));
const passedPlayers = (state) =>
    ((state && state.tricks_history) || []).filter((t) => t.type === "pass").map((t) => t.player);

// Punkty rozdającego przy 4 graczach: meldunek w musiku + 50 za każdego asa
function dealerMusikBonus(musik) {
    let pts = 0;
    musik.forEach((c) => {
        const [val, suit] = c.split("_");
        if (val === "A") pts += 50;
        if (val === "K" && musik.includes(`Q_${suit}`)) pts += MELD_VALUES[suit];
    });
    return pts;
}

function calculateNextShuffler(players, rounds) {
    if (rounds.length === 0) return players[0];
    return players[rounds.length % players.length];
}

function calculateNextMusik(players, rounds) {
    if (rounds.length === 0) return players[1 % players.length];
    return players[(rounds.length + 1) % players.length];
}

async function renderSetupOrWaitingScreen(game) {
    const tableArea = document.getElementById("table-area-content");
    const handContainer = document.getElementById("my-hand-container");
    const opponentLabel = document.getElementById("opponent-card-count");

    const dealer = nextShuffler;
    const isDealer = viewerName === dealer;

    opponentLabel.innerText = "Karty nie zostały jeszcze rozdane";
    document.getElementById("my-profile-label").innerHTML = `
        Zalogowany jako: <strong>${viewerName}</strong>
        <a href="#" onclick="logoutProfile()" style="margin-left: 12px; font-size: 11px; color: inherit; text-decoration: none;">
            Zmień profil 👤
        </a>`;
    handContainer.innerHTML =
        '<span style="color: #aaa;">Czekanie na karty...</span>';

    if (isDealer) {
        tableArea.innerHTML = `
            <div class="board-status-message">
                <h3>Jesteś Rozdającym!</h3>
                <p>Kliknij przycisk poniżej, aby potasować talię i rozdać karty ${
                    currentPlayers.length === 2
                        ? "dla Ciebie, rywala oraz dwóch musików"
                        : currentPlayers.length === 3
                          ? "wszystkim graczom (po 7) i 3 karty do musika"
                          : "trzem graczom (po 7) i 3 karty do musika. W tym rozdaniu pauzujesz i dostajesz punkty z musika (meldunek + 50 za asa)"
                }.</p>
                <button class="btn-primary" onclick="dealCardsAndStart()" style="width: 100%; height: 50px; font-size: 16px; margin-top: 15px;">
                    🎴 Rozdaj karty
                </button>
            </div>
        `;
    } else {
        tableArea.innerHTML = `
            <div class="board-status-message">
                <h3>Oczekiwanie na rozdanie</h3>
                <p>Gracz <strong>${dealer}</strong> rozdaje teraz karty. Poczekaj chwilę, Twoje karty pojawią się automatycznie na dole ekranu.</p>
            </div>
        `;
    }
}

async function dealCardsAndStart() {
    const VALUES = ["9", "J", "Q", "K", "10", "A"];
    const SUITS = ["H", "D", "C", "S"];
    let deck = [];

    SUITS.forEach((s) => {
        VALUES.forEach((v) => {
            deck.push(`${v}_${s}`);
        });
    });

    for (let i = deck.length - 1; i > 0; i--) {
        const j = Math.floor(Math.random() * (i + 1));
        [deck[i], deck[j]] = [deck[j], deck[i]];
    }

    const dealer = nextShuffler;
    const inRound = playersInRound(dealer);
    const perHand = currentPlayers.length === 2 ? 10 : 7;

    const hands = {};
    const tricksPoints = {};
    currentPlayers.forEach((p) => {
        hands[p] = [];
        tricksPoints[p] = 0;
    });
    inRound.forEach((p, i) => (hands[p] = deck.slice(i * perHand, (i + 1) * perHand)));
    const rest = deck.slice(inRound.length * perHand); // 4 karty (2 graczy) albo 3 karty (3–4 graczy)
    const musiks = currentPlayers.length === 2 ? [rest.slice(0, 2), rest.slice(2, 4)] : [rest];

    // 4 graczy: rozdający od razu dostaje punkty z musika
    if (currentPlayers.length === 4) tricksPoints[dealer] = dealerMusikBonus(rest);

    // Gracz na musiku ma obowiązkowe 100, licytację zaczyna następny gracz
    const initialActiveState = {
        game_id: parseInt(gameId),
        phase: "bidding",
        dealer,
        musik_player: nextMusik,
        current_bid: 100,
        bid_winner: nextMusik,
        turn_player: nextPlayer(nextMusik, inRound),
        hands,
        musiks,
        table_cards: [],
        trump_suit: null,
        tricks_points: tricksPoints,
        discarded_cards: [],
        tricks_history: [{ type: "bid", player: nextMusik, value: 100 }],
    };

    try {
        const response = await fetch(
            `${SUPABASE_URL}/rest/v1/tysiac_active_state`,
            {
                method: "POST",
                headers: {
                    apikey: SUPABASE_KEY,
                    Authorization: `Bearer ${SUPABASE_KEY}`,
                    "Content-Type": "application/json",
                },
                body: JSON.stringify(initialActiveState),
            },
        );

        if (response.ok) {
            initGame();
        } else {
            alert("Błąd rozdawania kart.");
        }
    } catch (err) {
        console.error("Błąd zapisu stanu rozdania:", err);
    }
}

/**
 * LOGIKA OBSŁUGI PLANSZY GRY
 */
function renderGamePlay() {
    const tableArea = document.getElementById("table-area-content");
    const handContainer = document.getElementById("my-hand-container");
    const opponentLabel = document.getElementById("opponent-card-count");

    // Zabezpieczenie przed wiszącymi kartami na koniec rundy
    const tableCards =
        activeState.phase === "round_end" ? [] : activeState.table_cards || [];
    const inRound = roundPlayers();
    const isTrickComplete = tableCards.length === inRound.length;
    const myHandRaw = activeState.hands[viewerName] || [];

    // --- AKTUALIZACJA PUNKTACJI W ROZDANIU I GRZE NA ŻYWO (GÓRA I DÓŁ EKRANU) ---
    const roundPts = (p) => (activeState.tricks_points ? activeState.tricks_points[p] || 0 : 0);
    const myRoundPoints = roundPts(viewerName);
    const myTotalPoints = totals[viewerName] || 0;
    const opponents = currentPlayers.filter((p) => p !== viewerName);

    if (opponents.length === 1) {
        const opponentName = opponents[0];
        const oppHand = activeState.hands[opponentName] || [];
        opponentLabel.innerText = `${opponentName}: ${oppHand.length} kart | Wynik: ${totals[opponentName] || 0} pkt (+${roundPts(opponentName)} w rozdaniu)`;
    } else {
        // 3–4 graczy: wiersz dla każdego rywala, kolejność jak przy stole (od gracza po mnie)
        const ordered = [];
        let cur = viewerName;
        while (ordered.length < opponents.length) {
            cur = nextPlayer(cur, opponents);
            ordered.push(cur);
        }
        opponentLabel.innerHTML = ordered
            .map((p) => {
                const sitsOut = !inRound.includes(p);
                const turn = p === activeState.turn_player && !sitsOut ? "▶ " : "";
                const info = sitsOut
                    ? `pauzuje · ${totals[p] || 0} pkt (+${roundPts(p)} z musika)`
                    : `${(activeState.hands[p] || []).length} kart · ${totals[p] || 0} pkt (+${roundPts(p)})`;
                return `<span class="opp-row${turn ? " is-turn" : ""}">${turn}<b>${escH(p)}</b>${p === activeState.dealer ? " 🃏" : ""}: ${info}</span>`;
            })
            .join("");
    }

    // Zmieniono na innerHTML, aby obsłużyć link do wylogowania
    const sitOutNote = inRound.includes(viewerName) ? "" : " · pauzujesz (rozdajesz)";
    document.getElementById("my-profile-label").innerHTML = `
        Ty (<strong>${escH(viewerName)}</strong>) | Wynik: <strong>${myTotalPoints}</strong> pkt (+${myRoundPoints} w rozdaniu)${sitOutNote}
        <a href="#" onclick="logoutProfile()" style="color: #ff9999; margin-left: 12px; text-decoration: underline; font-size: 11px; font-weight: bold; display: none;">Zmień profil 👤</a>
    `;

    if (
        activeState &&
        (activeState.phase === "playing" || activeState.phase === "round_end")
    ) {
        renderHistoryModalContent();
    }

    const isMyTurn = viewerName === activeState.turn_player;

    const trumpSymbols = {
        H: "♥ KIER (+100)",
        D: "♦ KARO (+80)",
        C: "♣ TREFL (+60)",
        S: "♠ PIK (+40)",
    };
    const currentTrumpDisplay = activeState.trump_suit
        ? trumpSymbols[activeState.trump_suit]
        : "brak";
    const isTrumpRed =
        activeState.trump_suit === "H" || activeState.trump_suit === "D";

    // Jeśli jesteśmy w fazie odrzucania kart, ustawiamy domyślny ostateczny bet na wygraną licytację
    if (
        activeState.phase === "discarding" &&
        chosenFinalBid < activeState.current_bid
    ) {
        chosenFinalBid = activeState.current_bid;
    }

    // --- FAZA A: LICYTACJA (Bidding) ---
    if (activeState.phase === "bidding") {
        if (isMyTurn) {
            const maxAllowedBid = calculateMaxAllowedBid(myHandRaw);
            const currentBid = activeState.current_bid;

            const bidValues = [
                100, 110, 120, 130, 140, 150, 160, 170, 180, 190, 200, 210, 220,
                230, 240, 250, 260, 270, 280, 290, 300, 310, 320, 330, 340, 350,
                360, 370, 380, 390, 400, 410,
            ];
            let gridButtonsHtml = "";

            bidValues.forEach((val) => {
                const isDisabled = val <= currentBid || val > maxAllowedBid;
                gridButtonsHtml += `<button class="bidding-btn" ${isDisabled ? "disabled" : ""} onclick="submitCustomBid(${val})">${val}</button>`;
            });

            const isBombDisabled = bombsUsedInGame[viewerName] === true;
            gridButtonsHtml += `<button class="bidding-btn btn-bomba" disabled onclick="submitBiddingBomb()">bomba</button>`;
            gridButtonsHtml += `<button class="bidding-btn btn-pas" onclick="submitPass()">pas</button>`;

            tableArea.innerHTML = `
                <div class="board-status-message" style="width: 100%; max-width: 340px; padding: 15px;">
                    <h3 style="margin-bottom: 5px;">Podejmij decyzję<span style="color:#d4af37"></span></h3>
                    <p style="font-size:12px; margin:0 0 10px 0;">Aktualna oferta: <strong>${currentBid}</strong> (${activeState.bid_winner})</p>
                    <div class="bidding-grid">${gridButtonsHtml}</div>
                </div>
            `;
        } else {
            tableArea.innerHTML = `
                <div class="board-status-message">
                    <h3>Licytacja</h3>
                    <p>Aktualna oferta: <strong>${activeState.current_bid}</strong> (${activeState.bid_winner})</p>
                    <p>Czekaj na decyzję gracza <strong>${activeState.turn_player}</strong>...</p>
                </div>
            `;
        }
    }
    // --- FAZA B: WYBÓR MUSIKA (Musik Choice) ---
    else if (activeState.phase === "musik_choice") {
        if (isMyTurn) {
            tableArea.innerHTML = `
                <div class="board-status-message">
                    <h3>Wygrałeś licytację za ${activeState.current_bid}!</h3>
                    <p>Wybierz jeden z dwóch musików leżących na stole:</p>
                    <div class="table-musiks-container">
                        <div class="card-back" onclick="selectMusik(0)"></div>
                        <div class="card-back" onclick="selectMusik(1)"></div>
                    </div>
                </div>
            `;
        } else {
            tableArea.innerHTML = `
                <div class="board-status-message">
                    <h3>Licytacja zakończona!</h3>
                    <p>Wygrał: <strong>${activeState.bid_winner}</strong> za stawkę: <strong>${activeState.current_bid}</strong></p>
                    <p>Trwa wybór musika przez gracza <strong>${activeState.bid_winner}</strong>...</p>
                </div>
            `;
        }
    }
    // --- FAZA C: JAWNE POKAZANIE KART (Musik Reveal) ---
    else if (activeState.phase === "musik_reveal") {
        const isBidOver120 = activeState.current_bid > 120;
        const revealedCards = activeState.discarded_cards || [];
        let revealedCardsHtml = revealedCards
            .map((c) => renderCardHTML(c))
            .join("");

        if (isMyTurn) {
            tableArea.innerHTML = `
                <div class="board-status-message">
                    <h3>Wybrany musik zawierał:</h3>
                    <div style="display: flex; gap: 10px; justify-content: center; margin: 15px 0;">
                        ${revealedCardsHtml}
                    </div>
                    <button class="btn-primary" onclick="addMusikToHand()" style="width: 100%; height: 44px;">
                        Dodaj do ręki
                    </button>
                </div>
            `;
        } else {
            if (isBidOver120) {
                tableArea.innerHTML = `
                    <div class="board-status-message">
                        <h3>Licytacja pow. 120! Musik jest jawny:</h3>
                        <div style="display: flex; gap: 10px; justify-content: center; margin: 15px 0;">
                            ${revealedCardsHtml}
                        </div>
                        <p style="font-size: 12px; color: #666;">Czekaj, aż ${activeState.bid_winner} weźmie karty do ręki...</p>
                    </div>
                `;
            } else {
                tableArea.innerHTML = `
                    <div class="board-status-message">
                        <h3>Wybór musika</h3>
                        <p>Licytacja do 120. Musik jest niejawny.</p>
                        <p style="font-size: 12px; color: #666;">Czekaj, aż ${activeState.bid_winner} doda karty do ręki...</p>
                    </div>
                `;
            }
        }
    }
    // --- FAZA D: ODRZUCANIE KART I OSTATECZNA DEKLARACJA (Discarding) ---
    else if (activeState.phase === "discarding") {
        if (isMyTurn) {
            const selectedCount = selectedDiscards.length;
            const canDiscard = selectedCount === 2;

            // Obliczamy limit na 12 kartach z podniesionym musikiem!
            const maxAllowedBid = calculateMaxAllowedBid(myHandRaw);
            const wonBid = activeState.current_bid;

            // Generujemy przyciski do ostatecznego podbicia gry
            const bidValues = [
                100, 110, 120, 130, 140, 150, 160, 170, 180, 190, 200, 210, 220,
                230, 240, 250, 260, 270, 280, 290, 300, 310, 320, 330, 340, 350,
                360, 370, 380, 390, 400, 410,
            ];
            let gridButtonsHtml = "";

            bidValues.forEach((val) => {
                const isDisabled = val < wonBid || val > maxAllowedBid;
                const isSelected = val === chosenFinalBid;

                gridButtonsHtml += `
                    <button class="bidding-btn ${isSelected ? "selected-final-bid" : ""}" 
                            ${isDisabled ? "disabled" : ""} 
                            onclick="selectFinalBid(${val})">
                        ${val}
                    </button>
                `;
            });

            // Przycisk bomba
            const isBombDisabled = bombsUsedInGame[viewerName] === true;
            gridButtonsHtml += `<button class="bidding-btn btn-bomba" ${isBombDisabled ? "disabled" : ""} onclick="submitBiddingBomb()">bomba</button>`;

            // Puste pole zamiast pasa (by zachować układ 4 kolumn)
            gridButtonsHtml += `<button class="bidding-btn" disabled style="background-color:#f5f5f5; grid-column: span 2;"></button>`;

            // 3–4 graczy: zaznaczone karty trafiają do rywali w kolejności po licytancie
            let giveHtml = "";
            if (isMultiGame()) {
                const targets = giveTargets(viewerName);
                giveHtml = `<div class="give-slots">${targets
                    .map((t, i) => {
                        const c = selectedDiscards[i];
                        const label = c ? `${c.split("_")[0]}${SUIT_SYMBOLS[c.split("_")[1]]}` : "–";
                        const red = c && (c.endsWith("_H") || c.endsWith("_D"));
                        return `<div class="give-slot"><small>Dla ${escH(t)}</small><b style="color:${red ? "#d93025" : "#2b1d22"}">${label}</b></div>`;
                    })
                    .join("")}${
                    selectedCount === 2
                        ? `<button type="button" class="give-swap" onclick="swapGiveCards()" aria-label="Zamień karty">⇄</button>`
                        : ""
                }</div>`;
            }

            tableArea.innerHTML = `
                <div class="board-status-message" style="width: 100%; max-width: 340px; padding: 15px;">
                    <h3>${isMultiGame() ? "Zadeklaruj grę i oddaj karty" : "Zadeklaruj grę i odrzuć karty"}</h3>
                    <p style="font-size:12px; margin:0 0 10px 0;">${
                        isMultiGame() ? "Wybierz z ręki po 1 karcie dla każdego rywala" : "Zaznaczono kart"
                    }: <strong style="color: #d93025;">${selectedCount} / 2</strong></p>
                    ${giveHtml}
                    <p style="font-size:11px; margin:0 0 10px 0; color:#666;">Wybierz ostateczny kontrakt (Twój limit: <strong>${maxAllowedBid}</strong>):</p>
                    
                    <!-- SIATKA OSTATECZNEJ DEKLARACJI -->
                    <div class="bidding-grid">${gridButtonsHtml}</div>

                    <button class="btn-primary" ${!canDiscard ? "disabled" : ""} onclick="submitDiscards()" style="width: 100%; height: 44px; margin-top: 15px;">
                        ${isMultiGame() ? "Oddaj" : "Odrzuć"} i graj za ${chosenFinalBid}
                    </button>
                </div>
            `;
        } else {
            tableArea.innerHTML = `
                <div class="board-status-message">
                    <h3>${isMultiGame() ? "Oddawanie kart" : "Faza odrzucania"}</h3>
                    <p>Gracz <strong>${escH(activeState.bid_winner)}</strong> ${
                        isMultiGame() ? "deklaruje grę i oddaje po 1 karcie każdemu rywalowi." : "odrzuca teraz 2 niepotrzebne karty."
                    }</p>
                    <p style="font-size: 12px; color: #666;">Czekaj na rozpoczęcie właściwej rozgrywki...</p>
                </div>
            `;
        }
    }
    // --- FAZA E: ROZGRYWKA WŁAŚCIWA (Playing tricks) ---
    else if (activeState.phase === "playing") {
        let tableContentHtml = "";

        if (isTrickComplete) {
            const trickResult = evaluateTrick(
                tableCards,
                activeState.trump_suit,
            );
            const isMeWinner = viewerName === trickResult.winner;

            tableContentHtml = `
                <div class="board-status-message" style="border-color: #d4af37;">
                    <h3 style="color: #d4af37; margin: 0 0 5px 0;">Wygrał: <strong>${trickResult.winner}</strong> (+${trickResult.pts} pkt)</h3>
                    <p style="font-size: 11px; color: #666; margin: 0;">Rozliczanie</p>
                </div>
            `;

            // --- REAKTYWNY TIMER (Wyzwala się tylko na telefonie zwycięzcy) ---
            if (isMeWinner) {
                if (!window.autoCollectTimeout) {
                    window.autoCollectTimeout = setTimeout(async () => {
                        window.autoCollectTimeout = null;
                        await autoCollectTrick();
                    }, 650);
                }
            }
        }

        let playedCardsHtml = "";
        tableCards.forEach((tc) => {
            playedCardsHtml += `
                <div class="played-card-container">
                    ${renderCardHTML(tc.card)}
                    <span class="player-tag-micro">${tc.player}</span>
                </div>
            `;
        });

        tableArea.innerHTML = `
            <div style="text-align: center; width: 100%;">
                <!-- JAWNA INFORMACJA O KONTRAKCIE DLA OBU GRACZY -->
                <div style="font-size: 13px; color: rgba(255,255,255,0.7); margin-bottom: 5px; font-weight: bold;">
                    Kontrakt: <strong style="color: #fff;">${activeState.current_bid}</strong> (gra ${activeState.bid_winner})
                </div>

                <!-- WSKAŹNIK ATUTU (KOZERY) NA ŚRODKU STOŁU -->
                <div style="display: inline-block; font-size: 14px; background: rgba(255,255,255,0.1); padding: 6px 15px; border-radius: 20px; border: 1px solid rgba(255,255,255,0.2); margin-bottom: 15px; font-weight: bold;">
                    Atut: <strong style="color: ${isTrumpRed ? "#ff4d4d" : "#fff"}">${currentTrumpDisplay}</strong>
                </div>

                <!-- Rzucone karty -->
                <div class="played-cards-table">
                    ${tableCards.length === 0 ? '<span style="color:rgba(255,255,255,0.4); font-style:italic;">Stół</span>' : playedCardsHtml}
                </div>
                <!-- Status lewy -->
                ${tableContentHtml}
            </div>
        `;
    }
    // --- FAZA F: PODSUMOWANIE RUNDY (Round End) ---
    else if (activeState.phase === "round_end") {
        const bidWinner = activeState.bid_winner;
        const bidAmount = activeState.current_bid || 0;

        const { scores: finalScores, raw, blocked } = computeFinalScores();
        let summaryHtml = "";

        currentPlayers.forEach((p) => {
            const rawPoints = raw[p];
            const finalPoints = finalScores[p];
            // Jasna etykieta: blokada 800 pkt, rozdający przy 4 graczach
            const blockLabel = blocked[p] && rawPoints > 0 ? ", > 800" : "";
            const what = roundPlayers().includes(p) ? "ugrane" : "rozdaje, z musika";

            summaryHtml += `
                <div style="display: flex; justify-content: space-between; margin-bottom: 10px; font-size: 16px; border-bottom: 1px solid #eee; padding-bottom: 5px;">
                    <span><strong>${escH(p)}</strong> (${what}: ${rawPoints}${blockLabel}):</span>
                    <span style="font-weight: bold; color: ${finalPoints >= 0 ? "#1e8e3e" : "#d93025"}">
                        ${finalPoints >= 0 ? "+" : ""}${finalPoints} pkt
                    </span>
                </div>
            `;
        });

        // 2 graczy: 4 karty (odrzut + niewybrany musik) dla zwycięzcy ostatniej lewy
        const extraCards = leftoverCards();
        if (extraCards.length) {
            const extraPoints = cardsValue(extraCards);
            // Zwycięzcą ostatniej lewy jest ten, na kim "utknęła" tura ruchu na końcu
            const lastTrickWinner = activeState.turn_player;
            const extraCardsHtml = extraCards.map((c) => renderCardHTML(c)).join("");

            summaryHtml += `
            <div style="margin-top: 15px; border-top: 2px dashed #ddd; padding-top: 15px; text-align: center;">
                <p style="margin: 0; font-size: 13px; color: #555;">
                    Ostatnią lewę zgarnął: <strong style="color: #1a472a;">${escH(lastTrickWinner)}</strong> (+${extraPoints} pkt)
                </p>
                <p style="margin: 5px 0 10px 0; font-size: 11px; color: #888;">
                    Karty z musika i odrzutów:
                </p>
                <div class="table-scroll" style="display: flex; gap: 5px; justify-content: center; transform: scale(0.85); height: 85px; margin-bottom: 5px; overflow: hidden;">
                    ${extraCardsHtml}
                </div>
            </div>
        `;
        }

        // SPRAWDZAMY CZY ZALOGOWANY GRACZ TO ZWYCIĘZCA LICYTACJI
        const isBidWinner = viewerName === bidWinner;

        tableArea.innerHTML = `
            <div class="board-status-message" style="width: 100%; max-width: 340px;">
                <h3 style="margin-top: 0; color: #1a472a;">Koniec Rozdania #${currentRoundsCount + 1}!</h3>
                <div style="background: #f9f9f9; padding: 15px; border-radius: 8px; margin-bottom: 15px; text-align: left;">
                    ${summaryHtml}
                </div>
                <!-- Przycisk zapisu widzi tylko zwycięzca licytacji, rywal widzi komunikat oczekiwania -->
                ${
                    isBidWinner
                        ? `
                    <button class="btn-primary" onclick="submitRoundEndToDatabase()" style="width: 100%; height: 48px; font-size: 16px;">
                        💾 Zapisz i przejdź dalej
                    </button>
                `
                        : `
                    <p style="font-size: 13px; color: #666; font-style: italic; text-align: center; margin-top: 15px;">
                        Czekanie na zapis rozdania przez gracza <strong>${bidWinner}</strong>...
                    </p>
                `
                }
            </div>
        `;
    }

    // Rysowanie kart w Twojej ręce (Dół ekranu)
    const myHandSorted = sortHand(myHandRaw);

    handContainer.innerHTML = "";
    myHandSorted.forEach((cardCode) => {
        let isClickable = false;
        let onClickJs = "";

        if (activeState.phase === "discarding" && isMyTurn) {
            isClickable = true;
            onClickJs = `toggleDiscardSelection('${cardCode}')`;
        } else if (
            activeState.phase === "playing" &&
            isMyTurn &&
            !isTrickComplete
        ) {
            isClickable = true;
            onClickJs = `playCard('${cardCode}')`;
        }

        const isSelected = selectedDiscards.includes(cardCode);
        const cardHTML = renderCardHTML(cardCode, isSelected, onClickJs);
        handContainer.innerHTML += cardHTML;
    });
}

/**
 * KLIKNIĘCIE W KARTĘ DO ODRZUCENIA (Zaznaczanie)
 */
function toggleDiscardSelection(cardCode) {
    const idx = selectedDiscards.indexOf(cardCode);
    if (idx > -1) {
        selectedDiscards.splice(idx, 1);
    } else {
        if (selectedDiscards.length >= 2) {
            selectedDiscards.shift();
        }
        selectedDiscards.push(cardCode);
    }
    renderGamePlay(); // <--- POPRAWKA: Bezpieczne wywołanie bez parametrów!
}

/**
 * WYSYŁANIE ODRZUCONYCH KART I ROZPOCZĘCIE ROZGRYWKI (Phase: 'playing')
 */
async function submitDiscards() {
    if (selectedDiscards.length !== 2) return;

    let myHand = activeState.hands[viewerName];

    // Walidacja wybranej z siatki ostatecznej deklaracji (wykorzystujemy globalne chosenFinalBid)
    const maxAllowedBid = calculateMaxAllowedBid(myHand); // Liczymy limit z kartami z musika!

    if (chosenFinalBid < activeState.current_bid) {
        alert(`Nie możesz zadeklarować mniej niż stawka licytacji (${activeState.current_bid})!`);
        return;
    }
    if (chosenFinalBid > maxAllowedBid) {
        alert(`Niedozwolona deklaracja! Twój limit z meldunków w ręce to ${maxAllowedBid}.`);
        return;
    }

    const newHands = {
        ...activeState.hands,
        [viewerName]: myHand.filter((c) => !selectedDiscards.includes(c)),
    };
    let discarded = selectedDiscards;

    // 3–4 graczy: karty nie są odrzucane, tylko trafiają do rywali (po jednej)
    if (isMultiGame()) {
        giveTargets(viewerName).forEach((t, i) => {
            newHands[t] = [...(newHands[t] || []), selectedDiscards[i]];
        });
        discarded = [];
    }

    const updatedState = {
        phase: "playing",
        turn_player: activeState.bid_winner,
        hands: newHands,
        discarded_cards: discarded,
        current_bid: chosenFinalBid,
    };

    selectedDiscards = [];
    chosenFinalBid = 100; // Resetujemy do domyślnej wartości dla kolejnej rundy

    await patchActiveState(updatedState);
}

window.swapGiveCards = swapGiveCards;
// Zamiana, który rywal dostaje którą kartę
function swapGiveCards() {
    if (selectedDiscards.length === 2) selectedDiscards.reverse();
    renderGamePlay();
}

/**
 * WYBÓR MUSIKA PRZEZ ZWYCIĘZCĘ LICYTACJI
 */
async function selectMusik(index) {
    const chosenMusik = activeState.musiks[index];
    const remainingMusik = activeState.musiks[1 - index];

    const updatedState = {
        phase: "musik_reveal",
        discarded_cards: chosenMusik,
        musiks: [remainingMusik],
    };

    await patchActiveState(updatedState);
}

/**
 * DODANIE WYBRANEGO MUSIKA DO RĘKI I PRZEJŚCIE DO FAZY ODRZUCANIA
 */
async function addMusikToHand() {
    const revealedCards = activeState.discarded_cards || [];
    const myCurrentHand = activeState.hands[viewerName] || [];

    const newHand = [...myCurrentHand, ...revealedCards];

    const updatedState = {
        phase: "discarding",
        hands: {
            ...activeState.hands,
            [viewerName]: newHand,
        },
        discarded_cards: [],
    };

    await patchActiveState(updatedState);
}

/**
 * WYSYŁANIE PODBICIA LICYTACJI
 */
async function submitCustomBid(bidValue) {
    if (activeState.phase !== "bidding" || viewerName !== activeState.turn_player) return;
    const stillIn = roundPlayers().filter((p) => !passedPlayers(activeState).includes(p));

    const updatedState = {
        current_bid: bidValue,
        bid_winner: viewerName,
        turn_player: nextPlayer(viewerName, stillIn),
        tricks_history: [...(activeState.tricks_history || []), { type: "bid", player: viewerName, value: bidValue }],
    };

    await patchActiveState(updatedState);
}

/**
 * RZUCENIE BOMBY PODCZAS LICYTACJI
 */
async function submitBiddingBomb() {
    if (
        !confirm(
            "Czy na pewno chcesz rzucić BOMBĘ? Rozdanie zakończy się bez punktów, a Ty stracisz swoją jedyną bombę w tej grze.",
        )
    ) {
        return;
    }

    // Bomba: nikt nie dostaje punktów (także rozdający przy 4 graczach)
    const newRound = {
        game_id: parseInt(gameId),
        round_number: currentRoundsCount + 1,
        shuffler: activeState.dealer,
        bid_winner: null,
        bid_amount: null,
        scores: Object.fromEntries(currentPlayers.map((p) => [p, p === viewerName ? "BOMBA" : 0])),
    };

    try {
        const responseRound = await fetch(
            `${SUPABASE_URL}/rest/v1/tysiac_rounds`,
            {
                method: "POST",
                headers: {
                    apikey: SUPABASE_KEY,
                    Authorization: `Bearer ${SUPABASE_KEY}`,
                    "Content-Type": "application/json",
                },
                body: JSON.stringify(newRound),
            },
        );

        if (responseRound.ok) {
            await fetch(
                `${SUPABASE_URL}/rest/v1/tysiac_active_state?game_id=eq.${gameId}`,
                {
                    method: "DELETE",
                    headers: {
                        apikey: SUPABASE_KEY,
                        Authorization: `Bearer ${SUPABASE_KEY}`,
                    },
                },
            );
            initGame();
        } else {
            alert("Błąd podczas rzucania bomby.");
        }
    } catch (err) {
        console.error("Błąd rzucania bomby:", err);
    }
}

/**
 * PASOWANIE LICYTACJI
 */
async function submitPass() {
    if (activeState.phase !== "bidding" || viewerName !== activeState.turn_player) return;
    if (viewerName === activeState.bid_winner) return; // najwyższa oferta nie może spasować

    const history = [...(activeState.tricks_history || []), { type: "pass", player: viewerName }];
    const stillIn = roundPlayers().filter((p) => !passedPlayers({ tricks_history: history }).includes(p));

    let updatedState;
    if (stillIn.length > 1) {
        // Licytacja trwa – kolejny gracz, który jeszcze nie spasował
        updatedState = { turn_player: nextPlayer(viewerName, stillIn), tricks_history: history };
    } else if (!isMultiGame()) {
        // 2 graczy: wybór jednego z dwóch musików
        updatedState = { phase: "musik_choice", turn_player: activeState.bid_winner, tricks_history: history };
    } else {
        // 3–4 graczy: jeden musik – od razu go odkrywamy licytantowi
        updatedState = {
            phase: "musik_reveal",
            turn_player: activeState.bid_winner,
            discarded_cards: (activeState.musiks && activeState.musiks[0]) || [],
            musiks: [],
            tricks_history: history,
        };
    }

    await patchActiveState(updatedState);
}

async function patchActiveState(data) {
    try {
        const response = await fetch(
            `${SUPABASE_URL}/rest/v1/tysiac_active_state?game_id=eq.${gameId}`,
            {
                method: "PATCH",
                headers: {
                    apikey: SUPABASE_KEY,
                    Authorization: `Bearer ${SUPABASE_KEY}`,
                    "Content-Type": "application/json",
                },
                body: JSON.stringify(data),
            },
        );

        if (response.ok) {
            initGame();
        }
    } catch (err) {
        console.error("Błąd licytacji:", err);
    }
}

function calculateTotals(players, rounds) {
    totals = {};
    players.forEach((p) => (totals[p] = 0));

    rounds.forEach((round) => {
        players.forEach((p) => {
            const val = round.scores[p];
            if (val !== "BOMBA") {
                totals[p] += parseInt(val) || 0;
            }
        });
    });
}

/**
 * SORTOWANIE KART: alfabetycznie kolorami, a wewnątrz starszeństwem Tysiąca (As ma 0, 9 ma 5)
 */
function sortHand(hand) {
    const SUIT_ORDER = { H: 0, D: 1, C: 2, S: 3 };
    const VALUE_ORDER = { A: 0, 10: 1, K: 2, Q: 3, J: 4, 9: 5 };

    return [...hand].sort((a, b) => {
        const [valA, suitA] = a.split("_");
        const [valB, suitB] = b.split("_");

        if (suitA !== suitB) {
            return SUIT_ORDER[suitA] - SUIT_ORDER[suitB];
        }
        return VALUE_ORDER[valA] - VALUE_ORDER[valB];
    });
}

function renderCardHTML(cardCode, isSelected = false, onClickJs = "") {
    const [val, suit] = cardCode.split("_");
    const isRed = suit === "H" || suit === "D";
    const suitSymbol = { H: "♥", D: "♦", C: "♣", S: "♠" }[suit];
    const colorClass = isRed ? "card-red" : "card-black";
    const valDisplay = val === "10" ? "10" : val;

    const selectedClass = isSelected ? "selected-for-discard" : "";

    return `
        <div class="playing-card ${colorClass} ${selectedClass}" ${onClickJs ? `onclick="${onClickJs}"` : ""} data-card="${cardCode}">
            <div class="card-corner top-left">
                <span>${valDisplay}</span>
                <span>${suitSymbol}</span>
            </div>
            <div class="card-center">${suitSymbol}</div>
            <div class="card-corner bottom-right">
                <span>${valDisplay}</span>
                <span>${suitSymbol}</span>
            </div>
        </div>
    `;
}

function setupRealtimeListener() {
    const supabaseClient = supabase.createClient(SUPABASE_URL, SUPABASE_KEY);

    supabaseClient
        .channel("tysiac-live-game-channel")
        .on(
            "postgres_changes",
            {
                event: "*",
                schema: "public",
                table: "tysiac_rounds",
                filter: `game_id=eq.${gameId}`,
            },
            () => initGame(),
        )
        .on(
            "postgres_changes",
            {
                event: "UPDATE",
                schema: "public",
                table: "tysiac_games",
                filter: `id=eq.${gameId}`,
            },
            () => initGame(),
        )
        .on(
            "postgres_changes",
            {
                event: "*",
                schema: "public",
                table: "tysiac_active_state",
                filter: `game_id=eq.${gameId}`,
            },
            () => initGame(),
        )
        .subscribe();
}

document.addEventListener("visibilitychange", () => {
    if (document.visibilityState === "visible") {
        initGame();
    }
});

// --- NOWE FUNKCJE POMOCNICZE SILNIKA GRY ---

/**
 * Obsługuje rzucenie karty na stół (natychmiastowy zapis do bazy)
 */
async function playCard(cardCode) {
    if (activeState.phase !== "playing") return;
    if (viewerName !== activeState.turn_player) return;

    const myHand = activeState.hands[viewerName] || [];
    const tableCards = activeState.table_cards || [];
    const inRound = roundPlayers();

    // 1. Walidacja Tysiąca (dokładanie do koloru/kozera)
    if (!isCardPlayable(cardCode, myHand, tableCards, activeState.trump_suit)) {
        alert("Niedozwolony ruch!");
        return;
    }

    // 2. Usuwamy kartę z ręki gracza i kładziemy ją na stół
    const newHand = myHand.filter((c) => c !== cardCode);
    const newTableCards = [...tableCards, { player: viewerName, card: cardCode }];
    const isTrickComplete = newTableCards.length === inRound.length;

    // --- AUTOMATYCZNE WYKRYWANIE MELDUNKU (MARRIAGE) ---
    let newTrumpSuit = activeState.trump_suit;
    const currentTricksPoints = { ...(activeState.tricks_points || {}) };
    if (!currentTricksPoints[viewerName]) currentTricksPoints[viewerName] = 0;

    if (tableCards.length === 0) {
        const [val, suit] = cardCode.split("_");
        if (val === "K" || val === "Q") {
            const partnerCard = `${val === "K" ? "Q" : "K"}_${suit}`;
            if (newHand.includes(partnerCard)) {
                newTrumpSuit = suit;
                currentTricksPoints[viewerName] += MELD_VALUES[suit] || 0; // Punkty dopisujemy od razu na żywo!
            }
        }
    }

    const updatedState = {
        table_cards: newTableCards,
        turn_player: isTrickComplete ? "" : nextPlayer(viewerName, inRound),
        hands: {
            ...activeState.hands,
            [viewerName]: newHand,
        },
        trump_suit: newTrumpSuit,
        tricks_points: currentTricksPoints,
    };

    await patchActiveState(updatedState);
}

/**
 * Walidacja dorzucania kart w Tysiącu (2–3 karty w lewie):
 * 1. Musisz dokładać do koloru pierwszej karty w lewie (jeśli masz) i przebić
 *    najwyższą kartę tego koloru na stole, jeśli możesz (chyba że lewę już przebito kozerem).
 * 2. Jeśli nie masz koloru, musisz rzucić kozera (jeśli jest i go masz).
 * 3. Jeśli nie masz ani koloru, ani kozera -> możesz rzucić cokolwiek.
 */
function isCardPlayable(cardCode, hand, tableCards, trumpSuit) {
    if (tableCards.length === 0) return true; // Pierwszy gracz rzuca cokolwiek

    const leadSuit = tableCards[0].card.split("_")[1];
    const [myVal, mySuit] = cardCode.split("_");
    const mySuitCards = hand.filter((c) => c.split("_")[1] === leadSuit);

    if (mySuitCards.length > 0) {
        // Obowiązek dorzucenia do koloru!
        if (mySuit !== leadSuit) return false;

        // Lewę przebito już kozerem – karta w kolorze i tak jej nie przejmie, więc bez obowiązku przebijania
        const trumpedOver =
            trumpSuit && leadSuit !== trumpSuit && tableCards.some((tc) => tc.card.split("_")[1] === trumpSuit);
        if (trumpedOver) return true;

        // Obowiązek PRZEBIJANIA najwyższej karty koloru leżącej na stole
        const highest = Math.max(
            ...tableCards.filter((tc) => tc.card.split("_")[1] === leadSuit).map((tc) => CARD_STRENGTH[tc.card.split("_")[0]]),
        );
        const canBeat = mySuitCards.some((c) => CARD_STRENGTH[c.split("_")[0]] > highest);
        return canBeat ? CARD_STRENGTH[myVal] > highest : true;
    }

    // Brak koloru pierwszej karty -> obowiązek KOZERA
    if (trumpSuit && hand.some((c) => c.split("_")[1] === trumpSuit)) {
        return mySuit === trumpSuit;
    }

    return true; // Brak koloru i kozery -> wolny ruch (rzucamy cokolwiek)
}

/**
 * Oblicza kto wygrał lewę (2 lub 3 karty) i ile punktów jest warta
 */
function evaluateTrick(tableCards, trumpSuit) {
    const leadSuit = tableCards[0].card.split("_")[1];
    const rank = (tc) => {
        const [val, suit] = tc.card.split("_");
        if (trumpSuit && suit === trumpSuit) return 100 + CARD_STRENGTH[val]; // kozer bije wszystko
        if (suit === leadSuit) return CARD_STRENGTH[val];
        return -1; // inny kolor nie bierze lewy
    };

    let best = tableCards[0];
    tableCards.forEach((tc) => {
        if (rank(tc) > rank(best)) best = tc;
    });

    const pts = tableCards.reduce((sum, tc) => sum + CARD_VALUES[tc.card.split("_")[0]], 0);
    return { winner: best.player, pts };
}

// Wartość punktowa kart
function cardsValue(cards) {
    return cards.reduce((sum, c) => sum + (CARD_VALUES[c.split("_")[0]] || 0), 0);
}

// 2 graczy: 2 odrzucone karty + niewybrany musik idą do zwycięzcy ostatniej lewy
function leftoverCards() {
    if (isMultiGame()) return [];
    const discarded = activeState.discarded_cards || [];
    const unchosenMusik = activeState.musiks && activeState.musiks[0] ? activeState.musiks[0] : [];
    return [...discarded, ...unchosenMusik];
}

// Wynik rozdania dla każdego gracza (licytant: ±kontrakt; reszta: zaokrąglone, blokada od 800 pkt;
// przy 4 graczach rozdający ma w tricks_points swoje punkty z musika)
function computeFinalScores() {
    const bidWinner = activeState.bid_winner;
    const bidAmount = activeState.current_bid || 0;
    const scores = {};
    const raw = {};
    const blocked = {};

    currentPlayers.forEach((p) => {
        const rawPoints = activeState.tricks_points[p] || 0;
        let finalPoints = customRound(rawPoints);
        // ZASADA 800 PKT: stan punktów PRZED tym rozdaniem
        const isBlockedBy800 = (totals[p] || 0) >= 800 && p !== bidWinner;

        if (p === bidWinner) {
            // Porównujemy surowe punkty przed zaokrągleniem!
            finalPoints = rawPoints < bidAmount ? -bidAmount : bidAmount;
        } else if (isBlockedBy800 && finalPoints > 0) {
            finalPoints = 0;
        }

        scores[p] = finalPoints;
        raw[p] = rawPoints;
        blocked[p] = isBlockedBy800;
    });
    return { scores, raw, blocked };
}

window.submitRoundEndToDatabase = submitRoundEndToDatabase; // Wystawienie do onclick

/**
 * Zapisuje oficjalnie zakończone rozdanie do tabeli szczegółów i czyści wirtualną planszę
 */
async function submitRoundEndToDatabase() {
    // ZABEZPIECZENIE: Tylko zwycięzca licytacji może wysłać ten formularz do bazy
    if (viewerName !== activeState.bid_winner) {
        alert("Tylko zwycięzca licytacji może zapisać to rozdanie!");
        return;
    }

    const bidWinner = activeState.bid_winner;
    const bidAmount = activeState.current_bid || 0;
    const finalScores = computeFinalScores().scores;

    const newRound = {
        game_id: parseInt(gameId),
        round_number: currentRoundsCount + 1,
        shuffler: activeState.dealer,
        bid_winner: bidWinner || null,
        bid_amount: bidWinner ? bidAmount : null,
        scores: finalScores,
    };

    try {
        const responseRound = await fetch(
            `${SUPABASE_URL}/rest/v1/tysiac_rounds`,
            {
                method: "POST",
                headers: {
                    apikey: SUPABASE_KEY,
                    Authorization: `Bearer ${SUPABASE_KEY}`,
                    "Content-Type": "application/json",
                },
                body: JSON.stringify(newRound),
            },
        );

        if (responseRound.ok) {
            // Czyścimy planszę (usuwamy aktywny stan z tysiac_active_state)
            await fetch(
                `${SUPABASE_URL}/rest/v1/tysiac_active_state?game_id=eq.${gameId}`,
                {
                    method: "DELETE",
                    headers: {
                        apikey: SUPABASE_KEY,
                        Authorization: `Bearer ${SUPABASE_KEY}`,
                    },
                },
            );

            initGame(); // Odświeżamy u siebie
        } else {
            alert("Błąd zapisu rundy do bazy.");
        }
    } catch (err) {
        console.error("Błąd zapisu końca rundy:", err);
    }
}

function calculateMaxAllowedBid(hand) {
    let maxBid = 120;
    if (hand.includes("K_H") && hand.includes("Q_H")) maxBid += 100;
    if (hand.includes("K_D") && hand.includes("Q_D")) maxBid += 80;
    if (hand.includes("K_C") && hand.includes("Q_C")) maxBid += 60;
    if (hand.includes("K_S") && hand.includes("Q_S")) maxBid += 40;
    return maxBid;
}

function customRound(val) {
    const absVal = Math.abs(val);
    const remainder = absVal % 10;
    let roundedAbs;

    if (remainder >= 6) {
        roundedAbs = absVal + (10 - remainder);
    } else {
        roundedAbs = absVal - remainder;
    }

    return val >= 0 ? roundedAbs : -roundedAbs;
}

window.selectFinalBid = selectFinalBid; // Wystawienie do kliknięcia na siatce

/**
 * Zapisuje lokalny wybór ostatecznego kontraktu z siatki i odświeża widok
 */
function selectFinalBid(val) {
    chosenFinalBid = val;
    renderGamePlay(); // Re-render, aby podświetlić wybrany przycisk na złoto
}

function renderLocalTrickComplete(newTableCards) {
    if (!activeState) return;
    activeState.table_cards = newTableCards;
    activeState.turn_player = ""; // Blokada kliknięć w karty
    renderGamePlay();
}

/**
 * Automatycznie zabiera lewę, dolicza punkty (oraz ew. 4 karty z musika) i sprząta stół w bazie danych
 */
async function autoCollectTrick() {
    const tableCards = activeState.table_cards || [];
    const inRound = roundPlayers();
    if (tableCards.length !== inRound.length) return;

    const trickResult = evaluateTrick(tableCards, activeState.trump_suit);
    const winner = trickResult.winner;

    const currentTricksPoints = { ...(activeState.tricks_points || {}) };
    if (!currentTricksPoints[winner]) currentTricksPoints[winner] = 0;

    // Ostatnia lewa = nikt z grających nie ma już kart
    const isRoundOver = inRound.every((p) => (activeState.hands[p] || []).length === 0);

    // ZASADA OSTATNIEJ LEWY (2 graczy): punkty z 4 odrzuconych kart
    const extraPoints = isRoundOver ? cardsValue(leftoverCards()) : 0;

    const trickEntry = {
        round_number: trickEntries(activeState).length + 1,
        cards: tableCards, // [ {player, card}, ... ]
        winner: winner,
        pts: trickResult.pts,
    };
    const newHistory = [...(activeState.tricks_history || []), trickEntry];

    currentTricksPoints[winner] += trickResult.pts + extraPoints;

    const updatedState = {
        table_cards: [], // Czyścimy stół
        turn_player: winner, // Zwycięzca zaczyna kolejną lewę
        tricks_points: currentTricksPoints,
        tricks_history: newHistory,
        phase: isRoundOver ? "round_end" : "playing",
    };

    await patchActiveState(updatedState);
}

window.logoutProfile = logoutProfile; // Wystawienie do onclick

/**
 * Czyści zapamiętany profil gracza na tym urządzeniu i przeładowuje grę
 */
function logoutProfile() {
    if (
        confirm(
            "Czy na pewno chcesz wylogować się z tego profilu i wybrać innego gracza na tym urządzeniu?",
        )
    ) {
        localStorage.removeItem(`tysiac-profile-${gameId}`);
        viewerName = null;
        location.reload(); // Przeładowanie strony zresetuje wszystkie zmienne i pokaże okno wyboru
    }
}

window.openHistoryModal = openHistoryModal; // Wystawienie do HTML
window.closeHistoryModal = closeHistoryModal; // Wystawienie do HTML

/**
 * Otwiera okno modalne historii lew
 */
function openHistoryModal() {
    document.getElementById("history-modal").style.display = "flex";
    renderHistoryModalContent(); // Odświeżamy treść przy otwarciu
}

/**
 * Zamyka okno historii lew
 */
function closeHistoryModal() {
    document.getElementById("history-modal").style.display = "none";
}

/**
 * Renderuje treść historii lew wewnątrz okna modalnego
 */
function renderHistoryModalContent() {
    const logList = document.getElementById("trick-log-list");
    if (!logList || !activeState) return;

    const all = activeState.tricks_history || [];
    const tricks = trickEntries(activeState);
    const bids = all.filter((t) => t.type === "bid" || t.type === "pass");
    let logHtml = "";

    const cardSpan = (code) => {
        const [val, suit] = code.split("_");
        const red = suit === "H" || suit === "D";
        return `<span style="color: ${red ? "#d93025" : "#333"}; font-weight: bold;">${val}${SUIT_SYMBOLS[suit]}</span>`;
    };

    if (bids.length) {
        logHtml += `
            <div style="padding: 8px 0; border-bottom: 1px solid #eee; font-size: 13px;">
                <strong>Licytacja:</strong> ${bids
                    .map((b) => `${escH(b.player)} ${b.type === "pass" ? "pas" : `<b>${b.value}</b>`}`)
                    .join(" · ")}
            </div>`;
    }

    tricks.forEach((t) => {
        logHtml += `
            <div style="padding: 8px 0; border-bottom: 1px solid #eee; display: flex; justify-content: space-between; align-items: center; gap: 10px;">
                <span>
                    <strong>${t.round_number}.</strong>
                    ${t.cards.map((c) => `${escH(c.player)} (${cardSpan(c.card)})`).join(" · ")}
                </span>
                <span style="font-weight: bold; color: #1e8e3e; white-space: nowrap;">➔ ${escH(t.winner)} (+${t.pts})</span>
            </div>
        `;
    });

    logList.innerHTML =
        logHtml ||
        '<span style="color:#aaa; font-style:italic; display:block; text-align:center; padding: 20px 0;">Brak rzuconych kart w tym rozdaniu.</span>';

    // Automatyczny scroll do dołu
    logList.scrollTop = logList.scrollHeight;
}

async function autoFinishGame(winnerName) {
    try {
        const response = await fetch(
            `${SUPABASE_URL}/rest/v1/tysiac_games?id=eq.${gameId}`,
            {
                method: "PATCH",
                headers: {
                    apikey: SUPABASE_KEY,
                    Authorization: `Bearer ${SUPABASE_KEY}`,
                    "Content-Type": "application/json",
                },
                body: JSON.stringify({
                    status: "finished",
                    winner: winnerName,
                }),
            },
        );

        if (response.ok) {
        }
    } catch (err) {
        console.error("Błąd automatycznego kończenia gry:", err);
    }
}

function showEndGameScreen(winnerName) {
    const tableArea = document.getElementById("table-area-content");
    const handContainer = document.getElementById("my-hand-container");
    const opponentLabel = document.getElementById("opponent-card-count");

    if (opponentLabel) opponentLabel.innerText = "🏆 Gra została zakończona";
    if (handContainer) handContainer.innerHTML = "";

    if (tableArea) {
        tableArea.innerHTML = `
            <div class="board-status-message" style="text-align: center; padding: 25px; border-color: #d4af37;">
                <h2 style="font-size: 24px; color: #d4af37; margin-top: 0;">🏆 Gra Zakończona!</h2>
                <p style="font-size: 18px; margin: 15px 0;">Zwycięzca: <strong style="font-size: 22px; color: #1e8e3e;">${winnerName}</strong></p>
                <p style="font-size: 16px; margin-bottom: 20px;">Końcowy wynik: <strong>${totals[winnerName] || 0} pkt</strong></p>
                <a href="tysiac.html" class="btn-primary" style="display: inline-block; text-decoration: none; padding: 12px 25px;">
                    Powrót do menu gier
                </a>
            </div>
        `;
    }
}
