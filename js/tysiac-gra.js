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

    // 1. Zabezpieczenie na 2 graczy
    if (currentPlayers.length !== 2) {
        document.getElementById("table-area-content").innerHTML = `
            <div class="board-status-message">
                <h3 style="color:#d93025;">Brak obsługi</h3>
                <p>Wirtualna rozgrywka na telefonach obsługuje obecnie wyłącznie grę dla 2 graczy!</p>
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
                <p>Kliknij przycisk poniżej, aby potasować talię i rozdać karty dla Ciebie, rywala oraz dwóch musików.</p>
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

    const hand1 = deck.slice(0, 10);
    const hand2 = deck.slice(10, 20);
    const musik1 = deck.slice(20, 22);
    const musik2 = deck.slice(22, 24);

    const p1 = currentPlayers[0];
    const p2 = currentPlayers[1];

    const initialActiveState = {
        game_id: parseInt(gameId),
        phase: "bidding",
        dealer: nextShuffler,
        musik_player: nextMusik,
        current_bid: 100,
        bid_winner: nextMusik,
        turn_player: nextShuffler,
        hands: {
            [p1]: hand1,
            [p2]: hand2,
        },
        musiks: [musik1, musik2],
        table_cards: [],
        trump_suit: null,
        tricks_points: {
            [p1]: 0,
            [p2]: 0,
        },
        discarded_cards: [],
        tricks_history: [],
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
    const isTrickComplete = tableCards.length === 2;

    const opponentName = currentPlayers.find((p) => p !== viewerName);
    const oppHand = activeState.hands[opponentName] || [];

    const myHandRaw = activeState.hands[viewerName] || [];

    // --- AKTUALIZACJA PUNKTACJI W ROZDANIU I GRZE NA ŻYWO (GÓRA I DÓŁ EKRANU) ---
    const oppRoundPoints = activeState.tricks_points
        ? activeState.tricks_points[opponentName] || 0
        : 0;
    const myRoundPoints = activeState.tricks_points
        ? activeState.tricks_points[viewerName] || 0
        : 0;
    const oppTotalPoints = totals[opponentName] || 0;
    const myTotalPoints = totals[viewerName] || 0;

    opponentLabel.innerText = `${opponentName}: ${oppHand.length} kart | Wynik: ${oppTotalPoints} pkt (+${oppRoundPoints} w rozdaniu)`;

    // Zmieniono na innerHTML, aby obsłużyć link do wylogowania
    document.getElementById("my-profile-label").innerHTML = `
        Ty (<strong>${viewerName}</strong>) | Wynik: <strong>${myTotalPoints}</strong> pkt (+${myRoundPoints} w rozdaniu)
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

            tableArea.innerHTML = `
                <div class="board-status-message" style="width: 100%; max-width: 340px; padding: 15px;">
                    <h3>Zadeklaruj grę i odrzuć karty</h3>
                    <p style="font-size:12px; margin:0 0 10px 0;">Zaznaczono kart: <strong style="color: #d93025;">${selectedCount} / 2</strong></p>
                    <p style="font-size:11px; margin:0 0 10px 0; color:#666;">Wybierz ostateczny kontrakt (Twój limit: <strong>${maxAllowedBid}</strong>):</p>
                    
                    <!-- SIATKA OSTATECZNEJ DEKLARACJI -->
                    <div class="bidding-grid">${gridButtonsHtml}</div>

                    <button class="btn-primary" ${!canDiscard ? "disabled" : ""} onclick="submitDiscards()" style="width: 100%; height: 44px; margin-top: 15px;">
                        Odrzuć i graj za ${chosenFinalBid}
                    </button>
                </div>
            `;
        } else {
            tableArea.innerHTML = `
                <div class="board-status-message">
                    <h3>Faza odrzucania</h3>
                    <p>Gracz <strong>${activeState.bid_winner}</strong> odrzuca teraz 2 niepotrzebne karty.</p>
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

        let finalScores = {};
        let summaryHtml = "";

        currentPlayers.forEach((p) => {
            const rawPoints = activeState.tricks_points[p] || 0;
            let finalPoints = customRound(rawPoints);

            // ZASADA 800 PKT: Sprawdzamy stan punktów PRZED tym rozdaniem
            const previousTotal = totals[p] || 0;
            const isBlockedBy800 = previousTotal >= 800 && p !== bidWinner;

            if (p === bidWinner) {
                // Jeśli ugrał mniej niż deklarował (porównujemy surowe punkty przed zaokrągleniem!)
                if (rawPoints < bidAmount) {
                    finalPoints = -bidAmount;
                } else {
                    finalPoints = bidAmount;
                }
            } else if (isBlockedBy800) {
                // Jeśli obrońca ma >= 800 punktów, nie może zdobyć punktów na cudzym rozdaniu
                if (finalPoints > 0) {
                    finalPoints = 0;
                }
            }

            finalScores[p] = finalPoints;

            // Tworzymy jasną etykietę informującą o blokadzie 800 pkt
            const blockLabel = isBlockedBy800 && rawPoints > 0 ? ", > 800" : "";

            summaryHtml += `
                <div style="display: flex; justify-content: space-between; margin-bottom: 10px; font-size: 16px; border-bottom: 1px solid #eee; padding-bottom: 5px;">
                    <span><strong>${p}</strong> (ugrane: ${rawPoints}${blockLabel}):</span>
                    <span style="font-weight: bold; color: ${finalPoints >= 0 ? "#1e8e3e" : "#d93025"}">
                        ${finalPoints >= 0 ? "+" : ""}${finalPoints} pkt
                    </span>
                </div>
            `;
        });

        // --- NOWE: OBLICZANIE PUNKTÓW I ODZYSKANIE 4 KART ZE STOŁU ---
        const discarded = activeState.discarded_cards || []; // 2 odrzucone karty
        const unchosenMusik =
            activeState.musiks && activeState.musiks[0]
                ? activeState.musiks[0]
                : []; // 2 karty z zamkniętego musika
        const extraCards = [...discarded, ...unchosenMusik];

        let extraPoints = 0;
        const VALUES = { A: 11, 10: 10, K: 4, Q: 3, J: 2, 9: 0 };
        extraCards.forEach((c) => {
            const val = c.split("_")[0];
            extraPoints += VALUES[val] || 0;
        });

        // Zwycięzcą ostatniej lewy jest ten, na kim "utknęła" tura ruchu na końcu
        const lastTrickWinner = activeState.turn_player;

        // Renderujemy 4 karty na dole podsumowania (skalujemy je do 0.8, by były kompaktowe na telefonie)
        let extraCardsHtml = extraCards.map((c) => renderCardHTML(c)).join("");

        summaryHtml += `
            <div style="margin-top: 15px; border-top: 2px dashed #ddd; padding-top: 15px; text-align: center;">
                <p style="margin: 0; font-size: 13px; color: #555;">
                    Ostatnią lewę zgarnął: <strong style="color: #1a472a;">${lastTrickWinner}</strong> (+${extraPoints} pkt)
                </p>
                <p style="margin: 5px 0 10px 0; font-size: 11px; color: #888;">
                    Karty z musika i odrzutów:
                </p>
                <div class="table-scroll" style="display: flex; gap: 5px; justify-content: center; transform: scale(0.85); height: 85px; margin-bottom: 5px; overflow: hidden;">
                    ${extraCardsHtml || '<span style="color:#aaa; font-style:italic;">brak kart</span>'}
                </div>
            </div>
        `;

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
    const maxAllowedBid = calculateMaxAllowedBid(myHand); // Liczymy limit na 12 kartach z musikiem!

    if (chosenFinalBid < activeState.current_bid) {
        alert(
            `Nie możesz zadeklarować mniej niż stawka licytacji (${activeState.current_bid})!`,
        );
        return;
    }
    if (chosenFinalBid > maxAllowedBid) {
        alert(
            `Niedozwolona deklaracja! Twój limit z meldunków w ręce to ${maxAllowedBid}.`,
        );
        return;
    }

    const newHand = myHand.filter((c) => !selectedDiscards.includes(c));

    const updatedState = {
        phase: "playing",
        turn_player: activeState.bid_winner,
        hands: {
            ...activeState.hands,
            [viewerName]: newHand,
        },
        discarded_cards: selectedDiscards,
        current_bid: chosenFinalBid,
    };

    selectedDiscards = [];
    chosenFinalBid = 100; // Resetujemy do domyślnej wartości dla kolejnej rundy

    await patchActiveState(updatedState);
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
    const opponentName = currentPlayers.find((p) => p !== viewerName);

    const updatedState = {
        current_bid: bidValue,
        bid_winner: viewerName,
        turn_player: opponentName,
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

    const opponentName = currentPlayers.find((p) => p !== viewerName);

    const newRound = {
        game_id: parseInt(gameId),
        round_number: currentRoundsCount + 1,
        shuffler: activeState.dealer,
        bid_winner: null,
        bid_amount: null,
        scores: {
            [viewerName]: "BOMBA",
            [opponentName]: 0,
        },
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
    const updatedState = {
        phase: "musik_choice",
        turn_player: activeState.bid_winner,
    };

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

    // 1. Walidacja Tysiąca (dokładanie do koloru/kozera)
    const isPlayable = isCardPlayable(
        cardCode,
        myHand,
        tableCards,
        activeState.trump_suit,
    );
    if (!isPlayable) {
        alert("Niedozwolony ruch!");
        return;
    }

    // 2. Usuwamy kartę z ręki gracza
    const newHand = myHand.filter((c) => c !== cardCode);

    // 3. Dodajemy kartę na stół
    const newTableCards = [
        ...tableCards,
        { player: viewerName, card: cardCode },
    ];
    const isTrickComplete = newTableCards.length === 2;
    const opponentName = currentPlayers.find((p) => p !== viewerName);

    // --- AUTOMATYCZNE WYKRYWANIE MELDUNKU (MARRIAGE) ---
    let newTrumpSuit = activeState.trump_suit;
    let currentTricksPoints = activeState.tricks_points || {};
    if (!currentTricksPoints[viewerName]) currentTricksPoints[viewerName] = 0;

    if (tableCards.length === 0) {
        const [val, suit] = cardCode.split("_");
        if (val === "K" || val === "Q") {
            const partnerVal = val === "K" ? "Q" : "K";
            const partnerCard = `${partnerVal}_${suit}`;
            if (newHand.includes(partnerCard)) {
                const MELD_VALUES = { H: 100, D: 80, C: 60, S: 40 };
                const meldPoints = MELD_VALUES[suit] || 0;

                newTrumpSuit = suit;
                currentTricksPoints[viewerName] += meldPoints; // Punkty dopisujemy od razu na żywo!

                console.log(
                    `Zgłoszono meldunek w kolorze ${suit}! Dodano +${meldPoints} pkt.`,
                );
            }
        }
    }

    const updatedState = {
        table_cards: newTableCards,
        turn_player: isTrickComplete ? "" : opponentName,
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
 * Walidacja dorzucania kart w Tysiącu:
 * 1. Musisz dokładać do koloru pierwszej karty w lewie (jeśli masz).
 * 2. Jeśli nie masz koloru, musisz rzucić kozera (jeśli jest i go masz).
 * 3. Jeśli nie masz ani koloru, ani kozera -> możesz rzucić cokolwiek.
 */
function isCardPlayable(cardCode, hand, tableCards, trumpSuit) {
    if (tableCards.length === 0) return true; // Pierwszy gracz rzuca cokolwiek

    const firstCard = tableCards[0].card;
    const firstSuit = firstCard.split("_")[1];
    const firstVal = firstCard.split("_")[0];
    const [myVal, mySuit] = cardCode.split("_");

    const STRENGTH = { A: 5, 10: 4, K: 3, Q: 2, J: 1, 9: 0 };

    const mySuitCards = hand.filter((c) => c.split("_")[1] === firstSuit);

    if (mySuitCards.length > 0) {
        // Obowiązek dorzucenia do koloru! (Jeśli rzucasz inny kolor -> błąd)
        if (mySuit !== firstSuit) return false;

        // Obowiązek PRZEBIJANIA wewnątrz koloru:
        // Sprawdzamy, czy mamy na ręce jakąkolwiek kartę w tym kolorze, która jest silniejsza od leżącej na stole
        const canBeatInSuit = mySuitCards.some(
            (c) => STRENGTH[c.split("_")[0]] > STRENGTH[firstVal],
        );

        if (canBeatInSuit) {
            // Jeśli możemy przebić, to rzucana karta MUSI być silniejsza od leżącej na stole
            return STRENGTH[myVal] > STRENGTH[firstVal];
        }

        return true; // Brak silniejszej karty w kolorze -> wolny ruch w obrębie tego koloru
    }

    // 2. Brak koloru pierwszej karty -> sprawdzamy obowiązek KOZERA
    if (trumpSuit) {
        const myTrumpCards = hand.filter((c) => c.split("_")[1] === trumpSuit);

        if (myTrumpCards.length > 0) {
            // Mamy kozera, więc musimy go dorzucić!
            return mySuit === trumpSuit;
        }
    }

    return true; // Brak koloru i kozery -> wolny ruch (rzucamy cokolwiek)
}

/**
 * Oblicza kto wygrał lewę i ile punktów jest warta
 */
function evaluateTrick(tableCards, trumpSuit) {
    const card1 = tableCards[0];
    const card2 = tableCards[1];

    const [val1, suit1] = card1.card.split("_");
    const [val2, suit2] = card2.card.split("_");

    const STRENGTH = { A: 5, 10: 4, K: 3, Q: 2, J: 1, 9: 0 };
    const VALUES = { A: 11, 10: 10, K: 4, Q: 3, J: 2, 9: 0 };

    let winner = card1.player; // Domyślnie wygrywa pierwszy rzucający

    if (trumpSuit) {
        if (suit2 === trumpSuit && suit1 !== trumpSuit) {
            winner = card2.player; // Przebicie kozerem
        } else if (suit1 === trumpSuit && suit2 === trumpSuit) {
            if (STRENGTH[val2] > STRENGTH[val1]) winner = card2.player; // Obaj rzucili kozera - wygrywa silniejszy
        } else if (suit1 !== trumpSuit && suit2 !== trumpSuit) {
            if (suit2 === suit1 && STRENGTH[val2] > STRENGTH[val1])
                winner = card2.player; // Normalna walka w kolorze
        }
    } else {
        if (suit2 === suit1 && STRENGTH[val2] > STRENGTH[val1]) {
            winner = card2.player; // Walka bez kozera
        }
    }

    const pts = VALUES[val1] + VALUES[val2];
    return { winner, pts };
}

/**
 * Zwycięzca lewy zabiera karty, dopisuje sobie punkty i zaczyna kolejną turę
 */
async function collectTrick() {
    const tableCards = activeState.table_cards || [];
    if (tableCards.length !== 2) return;

    const trickResult = evaluateTrick(tableCards, activeState.trump_suit);
    const winner = trickResult.winner;

    // Pobieramy aktualne punkty z lew i dodajemy nowe
    let currentTricksPoints = activeState.tricks_points || {};
    if (!currentTricksPoints[winner]) currentTricksPoints[winner] = 0;

    // Sprawdzamy czy to była ostatnia lewa (gracze nie mają już kart w rękach)
    const opponentName = currentPlayers.find((p) => p !== winner);
    const myHandCount = (activeState.hands[winner] || []).length;
    const oppHandCount = (activeState.hands[opponentName] || []).length;

    const isRoundOver = myHandCount === 0 && oppHandCount === 0;

    // ZASADA OSTATNIEJ LEWY: Zgarnianie punktów z 4 odrzuconych kart
    let extraPoints = 0;
    if (isRoundOver) {
        const discarded = activeState.discarded_cards || []; // 2 odrzucone karty licytanta
        const unchosenMusik =
            activeState.musiks && activeState.musiks[0]
                ? activeState.musiks[0]
                : []; // 2 karty z zamkniętego musika
        const allExtraCards = [...discarded, ...unchosenMusik];

        const VALUES = { A: 11, 10: 10, K: 4, Q: 3, J: 2, 9: 0 };
        allExtraCards.forEach((c) => {
            const val = c.split("_")[0];
            extraPoints += VALUES[val] || 0;
        });
    }

    // Dodajemy punkty z lewy oraz punkty ekstra z ostatniego rozdania
    currentTricksPoints[winner] += trickResult.pts + extraPoints;

    const updatedState = {
        table_cards: [], // Czyścimy stół
        turn_player: winner, // Zwycięzca zaczyna kolejną lewę
        tricks_points: currentTricksPoints, // Zapisujemy punkty
        phase: isRoundOver ? "round_end" : "playing", // Przechodzimy do podsumowania na koniec
    };

    await patchActiveState(updatedState);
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

    let finalScores = {};
    currentPlayers.forEach((p) => {
        const rawPoints = activeState.tricks_points[p] || 0;
        let finalPoints = customRound(rawPoints);

        const previousTotal = totals[p] || 0;
        const isBlockedBy800 = previousTotal >= 800 && p !== bidWinner;

        if (p === bidWinner) {
            if (rawPoints < bidAmount) {
                finalPoints = -bidAmount;
            } else {
                finalPoints = bidAmount;
            }
        } else if (isBlockedBy800) {
            if (finalPoints > 0) {
                finalPoints = 0; // Blokada 800
            }
        }
        finalScores[p] = finalPoints;
    });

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
    if (tableCards.length !== 2) return;

    const trickResult = evaluateTrick(tableCards, activeState.trump_suit);
    const winner = trickResult.winner;

    let currentTricksPoints = activeState.tricks_points || {};
    if (!currentTricksPoints[winner]) currentTricksPoints[winner] = 0;

    // Sprawdzamy czy to była ostatnia lewa (gracze nie mają już kart w rękach)
    const opponentName = currentPlayers.find((p) => p !== winner);
    const myHandCount = (activeState.hands[winner] || []).length;
    const oppHandCount = (activeState.hands[opponentName] || []).length;

    const isRoundOver = myHandCount === 0 && oppHandCount === 0;

    // ZASADA OSTATNIEJ LEWY: Zgarnianie punktów z 4 odrzuconych kart
    let extraPoints = 0;
    if (isRoundOver) {
        const discarded = activeState.discarded_cards || [];
        const unchosenMusik =
            activeState.musiks && activeState.musiks[0]
                ? activeState.musiks[0]
                : [];
        const allExtraCards = [...discarded, ...unchosenMusik];

        const VALUES = { A: 11, 10: 10, K: 4, Q: 3, J: 2, 9: 0 };
        allExtraCards.forEach((c) => {
            const val = c.split("_")[0];
            extraPoints += VALUES[val] || 0;
        });
    }

    const trickEntry = {
        round_number: (activeState.tricks_history || []).length + 1,
        cards: tableCards, // [ {player, card}, {player, card} ]
        winner: winner,
        pts: trickResult.pts,
    };
    const newHistory = [...(activeState.tricks_history || []), trickEntry];

    // Dodanie punktów
    currentTricksPoints[winner] += trickResult.pts + extraPoints;

    const updatedState = {
        table_cards: [], // Czyścimy stół
        turn_player: winner, // Zwycięzca zaczyna kolejną lewę
        tricks_points: currentTricksPoints, // Zapisujemy punkty
        tricks_history: newHistory, // Zapisujemy nową historię lew!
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

    const history = activeState.tricks_history || [];
    let logHtml = "";

    const getCardSymbol = (code) => {
        const [val, suit] = code.split("_");
        const suitSymbol = { H: "♥", D: "♦", C: "♣", S: "♠" }[suit];
        return `${val}${suitSymbol}`;
    };

    history.forEach((t) => {
        const c1 = t.cards[0];
        const c2 = t.cards[1];
        const displayCard1 = getCardSymbol(c1.card);
        const displayCard2 = getCardSymbol(c2.card);

        const isRed1 = c1.card.endsWith("_H") || c1.card.endsWith("_D");
        const isRed2 = c2.card.endsWith("_H") || c2.card.endsWith("_D");

        logHtml += `
            <div style="padding: 8px 0; border-bottom: 1px solid #eee; display: flex; justify-content: space-between; align-items: center;">
                <span>
                    <strong>${t.round_number}.</strong> 
                    ${c1.player} (<span style="color: ${isRed1 ? "#d93025" : "#333"}; font-weight: bold;">${displayCard1}</span>) vs 
                    ${c2.player} (<span style="color: ${isRed2 ? "#d93025" : "#333"}; font-weight: bold;">${displayCard2}</span>)
                </span>
                <span style="font-weight: bold; color: #1e8e3e; margin-left: 10px;">➔ ${t.winner} (+${t.pts})</span>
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
