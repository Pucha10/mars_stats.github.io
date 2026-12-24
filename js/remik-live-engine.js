// Remik na żywo – silnik reguł (bez DOM i bez bazy; testowalny w Node).
// Zasady (ustalone z Dawidem 2026-12-18):
//  - 2–4 graczy, 2 talie + 2 jokery (106 kart); każdy 14 kart, rozdający 15 i zaczyna (bez dobierania).
//  - Tura: dobierz (talia albo stos) → wykładaj / dokładaj / podmieniaj jokery → wyrzuć 1 kartę.
//  - Sekwens: min. 3 kolejne karty w jednym kolorze, A-2-3 i Q-K-A tak, K-A-2 nie.
//    Grupa: 3–4 karty tej samej wartości w różnych kolorach (bez dwóch identycznych).
//    Jokery: dowolnie wiele w układzie, ale min. 1 prawdziwa karta.
//  - Pierwsze wyłożenie: min. 51 pkt + co najmniej jeden czysty sekwens (bez jokera).
//    As 10 (w A-2-3 jako 1), figury 10, blotki wg oczek, joker = karta, którą zastępuje.
//  - Ze stosu przed wyłożeniem tylko wtedy, gdy w tej turze schodzisz z ręki.
//    Kartę wziętą ze stosu trzeba w tej samej turze wyłożyć albo dołożyć (nie można jej zatrzymać ani od razu wyrzucić).
//    Jeśli się nie da: karta wraca na stos, a gracz traci turę.
//  - Dokładanie do wszystkich układów i podmiana jokera – po swoim wyłożeniu. Układów nie wolno przekładać.
//    W grupie jokera podmienia się dopiero, gdy leżą 4 karty (np. D♥ D♦ D♠ + joker → D♣ zabiera jokera).
//  - Zejście: ostatnią kartę trzeba wyrzucić. Przegrani tracą tyle, ile mają kart na ręce.
//  - Koniec talii: tasuje się stos odrzuconych (bez wierzchniej karty).
(function (root) {
    const SUITS = ["S", "H", "D", "C"];
    const RANKS = ["A", "2", "3", "4", "5", "6", "7", "8", "9", "10", "J", "Q", "K"];
    const SUIT_SYMBOL = { S: "♠", H: "♥", D: "♦", C: "♣" };
    const SUIT_ORDER = { S: 0, H: 1, C: 2, D: 3 };
    const RANK_NUM = { A: 14, J: 11, Q: 12, K: 13 };
    const OPEN_MIN = 51;

    // ---------- karty ----------
    // Kod karty: ranga + kolor + numer talii, np. "10H1", "AS2"; jokery "X1", "X2".
    function newDeck() {
        const deck = [];
        for (const d of [1, 2]) for (const s of SUITS) for (const r of RANKS) deck.push(`${r}${s}${d}`);
        deck.push("X1", "X2");
        return deck;
    }
    function shuffle(arr, rng = Math.random) {
        const a = arr.slice();
        for (let i = a.length - 1; i > 0; i--) {
            const j = Math.floor(rng() * (i + 1));
            [a[i], a[j]] = [a[j], a[i]];
        }
        return a;
    }
    const isJoker = (c) => c[0] === "X";
    function parse(c) {
        if (isJoker(c)) return { joker: true };
        const body = c.slice(0, -1);
        const suit = body.slice(-1);
        const rank = body.slice(0, -1);
        return { joker: false, rank, suit, num: RANK_NUM[rank] || Number(rank) };
    }
    // Ranga na pozycji w układzie: 1 = as w A-2-3, 14 = as wysoki
    const rankName = (n) => (n === 1 || n === 14 ? "A" : n === 11 ? "J" : n === 12 ? "Q" : n === 13 ? "K" : String(n));
    const rankValue = (n) => (n === 1 ? 1 : n >= 10 ? 10 : n);
    function label(c) {
        if (isJoker(c)) return "Joker";
        const p = parse(c);
        return `${p.rank}${SUIT_SYMBOL[p.suit]}`;
    }

    // ---------- układy ----------
    // Układ: { id, owner, type: "run"|"set", suit?, rank?, items: [{c, r}] }  (r = ranga, którą karta gra; dla jokera też)
    const meldPoints = (m) => m.items.reduce((s, it) => s + rankValue(it.r), 0);
    const isClean = (m) => m.type === "run" && !m.items.some((it) => isJoker(it.c));
    const meldText = (m) =>
        m.type === "run"
            ? `${rankName(m.items[0].r)}–${rankName(m.items[m.items.length - 1].r)}${SUIT_SYMBOL[m.suit]}`
            : `${rankName(m.rank)} ×${m.items.length}`;

    // Sekwens z kart `cards` dołożonych do stałych pozycji `fixed` (istniejący układ). Zwraca listę wariantów.
    function runOptions(cards, fixed = []) {
        const nat = cards.filter((c) => !isJoker(c)).map(parse);
        const jokers = cards.filter(isJoker);
        const fixedNat = fixed.filter((it) => !isJoker(it.c)).map((it) => parse(it.c));
        const suits = new Set([...nat, ...fixedNat].map((p) => p.suit));
        if (suits.size !== 1) return [];
        if (nat.length + fixedNat.length === 0) return [];
        const suit = [...suits][0];
        const out = [];
        for (const aceLow of [false, true]) {
            if (aceLow && !nat.some((p) => p.rank === "A")) continue;
            const pos = new Map(fixed.map((it) => [it.r, it.c]));
            let ok = true;
            for (let i = 0; i < nat.length; i++) {
                const r = nat[i].rank === "A" ? (aceLow ? 1 : 14) : nat[i].num;
                if (pos.has(r)) {
                    ok = false;
                    break;
                }
                pos.set(r, cards.filter((c) => !isJoker(c))[i]);
            }
            if (!ok) continue;
            const keys = [...pos.keys()];
            let lo = Math.min(...keys);
            let hi = Math.max(...keys);
            const holes = hi - lo + 1 - pos.size;
            if (holes > jokers.length) continue;
            let extra = jokers.length - holes;
            while (extra > 0 && hi < 14) hi++, extra--;
            while (extra > 0 && lo > 1) lo--, extra--;
            if (extra > 0 || hi - lo > 12 || hi - lo + 1 < 3) continue;
            const free = jokers.slice();
            const items = [];
            for (let r = lo; r <= hi; r++) items.push({ c: pos.has(r) ? pos.get(r) : free.shift(), r });
            out.push({ type: "run", suit, items });
        }
        // Najpierw wariant z większą liczbą punktów (zwykle as wysoki)
        return out
            .map((m) => ({ ...m, points: meldPoints(m) }))
            .sort((a, b) => b.points - a.points)
            .filter((m, i, arr) => i === 0 || JSON.stringify(m.items) !== JSON.stringify(arr[0].items));
    }

    // Grupa z kart `cards` dołożonych do `fixed`
    function setOptions(cards, fixed = []) {
        const all = [...fixed.map((it) => it.c), ...cards];
        const nat = all.filter((c) => !isJoker(c)).map(parse);
        if (!nat.length || all.length < 3 || all.length > 4) return [];
        if (new Set(nat.map((p) => p.num)).size !== 1) return [];
        if (new Set(nat.map((p) => p.suit)).size !== nat.length) return [];
        const r = nat[0].num;
        const m = { type: "set", rank: r, items: all.map((c) => ({ c, r })) };
        return [{ ...m, points: meldPoints(m) }];
    }

    // Warianty nowego układu z zaznaczonych kart (zwykle 1; przy 1 karcie + jokerach także grupa i sekwens)
    function newMeldOptions(cards) {
        if (cards.length < 3) return [];
        return [...runOptions(cards), ...setOptions(cards)];
    }
    // Warianty dołożenia kart do istniejącego układu (typ się nie zmienia, istniejące karty zostają na miejscach)
    function addOptions(meld, cards) {
        if (!cards.length) return [];
        const opts = meld.type === "run" ? runOptions(cards, meld.items) : setOptions(cards, meld.items);
        return opts.map((o) => ({ ...meld, ...o, id: meld.id, owner: meld.owner }));
    }
    // Podmiana jokera: prawdziwa karta zajmuje miejsce jokera, joker wraca do ręki. Zwraca {meld, joker} albo null.
    function swapJoker(meld, card) {
        if (isJoker(card)) return null;
        const p = parse(card);
        let idx = -1;
        if (meld.type === "run") {
            if (p.suit !== meld.suit) return null;
            idx = meld.items.findIndex(
                (it) => isJoker(it.c) && (it.r === p.num || (p.rank === "A" && (it.r === 1 || it.r === 14))),
            );
        } else {
            // W grupie jokera można zabrać dopiero, gdy grupa ma 4 karty (wtedy wiadomo, którą kartę zastępuje);
            // w grupie 3-kartowej brakującą kartę się dokłada.
            if (meld.items.length < 4) return null;
            const suits = meld.items.filter((it) => !isJoker(it.c)).map((it) => parse(it.c).suit);
            if (p.num !== meld.rank || suits.includes(p.suit)) return null;
            idx = meld.items.findIndex((it) => isJoker(it.c));
        }
        if (idx < 0) return null;
        const items = meld.items.map((it, i) => (i === idx ? { c: card, r: it.r } : it));
        return { meld: { ...meld, items }, joker: meld.items[idx].c };
    }

    // ---------- stan rozdania ----------
    function deal(players, dealer, rng = Math.random) {
        const deck = shuffle(newDeck(), rng);
        const hands = {};
        for (const p of players) hands[p] = deck.splice(0, p === dealer ? 15 : 14);
        return {
            dealer,
            turn_player: dealer,
            phase: "play", // rozdający zaczyna bez dobierania
            hands,
            deck,
            discard: [],
            melds: [],
            opened: [],
            drew: null,
            winner: null,
            next_meld: 1,
        };
    }
    const nextPlayer = (players, p) => players[(players.indexOf(p) + 1) % players.length];
    const clone = (o) => JSON.parse(JSON.stringify(o));

    function drawFromDeck(state, p) {
        if (state.phase !== "draw" || state.turn_player !== p) throw new Error("Teraz nie dobierasz.");
        const s = clone(state);
        if (!s.deck.length) {
            // Koniec talii: tasujemy stos bez wierzchniej karty
            if (s.discard.length < 2) throw new Error("Talia i stos są puste – weź kartę ze stosu.");
            const top = s.discard.pop();
            s.deck = shuffle(s.discard);
            s.discard = [top];
        }
        const card = s.deck.shift();
        s.hands[p].push(card);
        s.phase = "play";
        s.drew = { from: "deck" };
        return { state: s, card };
    }
    function drawFromDiscard(state, p) {
        if (state.phase !== "draw" || state.turn_player !== p) throw new Error("Teraz nie dobierasz.");
        if (!state.discard.length) throw new Error("Stos jest pusty.");
        const s = clone(state);
        const card = s.discard.pop();
        s.hands[p].push(card);
        s.phase = "play";
        s.drew = { from: "discard", card };
        return { state: s, card };
    }
    // Oddanie karty wziętej ze stosu, której nie da się użyć: karta wraca na stos, a gracz traci turę
    // (bez dobierania z talii) – niezależnie od tego, czy ma już wyłożenie.
    function returnDiscard(state, p, players) {
        if (state.phase !== "play" || state.turn_player !== p || !state.drew || state.drew.from !== "discard")
            throw new Error("Nie ma czego oddać.");
        const s = clone(state);
        const i = s.hands[p].indexOf(s.drew.card);
        if (i < 0) throw new Error("Tej karty nie ma już na ręce.");
        s.hands[p].splice(i, 1);
        s.discard.push(s.drew.card);
        s.phase = "draw";
        s.drew = null;
        s.turn_player = nextPlayer(players || Object.keys(s.hands), p);
        return s;
    }

    // ---------- tura (szkic na telefonie gracza, zapisywany dopiero po wyrzuceniu karty) ----------
    function startDraft(state, p) {
        return {
            player: p,
            hand: state.hands[p].slice(),
            melds: clone(state.melds),
            newIds: [],
            openedBefore: state.opened.includes(p),
            nextId: state.next_meld,
        };
    }
    const newMelds = (d) => d.melds.filter((m) => d.newIds.includes(m.id));
    const draftPoints = (d) => newMelds(d).reduce((s, m) => s + meldPoints(m), 0);
    const openingOk = (d) => draftPoints(d) >= OPEN_MIN && newMelds(d).some(isClean);
    const canTouchTable = (d) => d.openedBefore || openingOk(d);

    function takeFromHand(d, cards) {
        for (const c of cards) if (!d.hand.includes(c)) throw new Error("Tej karty nie masz na ręce.");
        if (d.hand.length - cards.length < 1) throw new Error("Ostatnią kartę musisz wyrzucić – zostaw ją na ręce.");
        d.hand = d.hand.filter((c) => !cards.includes(c));
    }
    // Zwraca {choose: warianty}, gdy trzeba wybrać (grupa czy sekwens), inaczej zmienia szkic
    function draftMeld(d, cards, choice) {
        const opts = newMeldOptions(cards);
        if (!opts.length) throw new Error("To nie jest poprawny sekwens ani grupa.");
        if (opts.length > 1 && choice == null) return { choose: opts };
        const o = opts[choice || 0];
        takeFromHand(d, cards);
        const m = { id: d.nextId++, owner: d.player, type: o.type, items: o.items };
        if (o.type === "run") m.suit = o.suit;
        else m.rank = o.rank;
        d.melds.push(m);
        d.newIds.push(m.id);
        return { ok: true, meld: m };
    }
    function draftAdd(d, meldId, cards, choice) {
        const meld = d.melds.find((m) => m.id === meldId);
        if (!meld) throw new Error("Nie ma takiego układu.");
        if (!d.newIds.includes(meldId) && !canTouchTable(d))
            throw new Error(`Do układów na stole dokładasz dopiero po wyłożeniu (min. ${OPEN_MIN} pkt i czysty sekwens).`);
        const opts = addOptions(meld, cards);
        if (!opts.length) throw new Error("Tych kart nie da się dołożyć do tego układu.");
        if (opts.length > 1 && choice == null) return { choose: opts };
        const o = opts[choice || 0];
        const wasOk = !d.openedBefore && openingOk(d);
        const before = meld.items;
        meld.items = o.items;
        if (wasOk && !openingOk(d)) {
            meld.items = before;
            throw new Error("To zepsułoby pierwsze wyłożenie (czysty sekwens nie może dostać jokera). Dołóż to po wyłożeniu.");
        }
        try {
            takeFromHand(d, cards);
        } catch (err) {
            meld.items = before;
            throw err;
        }
        return { ok: true, meld };
    }
    function draftSwap(d, meldId, card) {
        const meld = d.melds.find((m) => m.id === meldId);
        if (!meld) throw new Error("Nie ma takiego układu.");
        if (!canTouchTable(d)) throw new Error(`Jokera podmieniasz dopiero po wyłożeniu (min. ${OPEN_MIN} pkt i czysty sekwens).`);
        if (!d.hand.includes(card)) throw new Error("Tej karty nie masz na ręce.");
        const res = swapJoker(meld, card);
        if (!res) throw new Error("Ta karta nie zastępuje jokera w tym układzie.");
        meld.items = res.meld.items;
        d.hand = d.hand.filter((c) => c !== card);
        d.hand.push(res.joker);
        return { ok: true, meld, joker: res.joker };
    }
    // Kierunek wyświetlania sekwensu (rosnąco / malejąco) – ustawia właściciel układu w swojej turze,
    // zapisuje się razem z turą (pole desc w układzie; na punkty i reguły nie wpływa)
    function draftFlipRun(d, meldId) {
        const meld = d.melds.find((m) => m.id === meldId);
        if (!meld || meld.type !== "run") throw new Error("Kierunek zmienia się tylko w sekwensach.");
        if (meld.owner !== d.player) throw new Error("Kierunek sekwensu ustawia ten, kto go wyłożył.");
        meld.desc = !meld.desc;
        return { ok: true, meld };
    }
    // Karty układu w kolejności do pokazania
    const displayItems = (m) => (m.type === "run" && m.desc ? m.items.slice().reverse() : m.items);

    // Co da się zrobić zaznaczonymi kartami z danym układem: "add", "swap" albo oba
    function tableActions(d, meldId, cards) {
        const meld = d.melds.find((m) => m.id === meldId);
        if (!meld || !cards.length) return [];
        const acts = [];
        if (addOptions(meld, cards).length) acts.push("add");
        if (cards.length === 1 && swapJoker(meld, cards[0])) acts.push("swap");
        return acts;
    }

    // Wyrzucenie karty kończy turę. Sprawdza całą turę i zwraca nowy stan.
    function finishTurn(state, d, discardCard, players) {
        const p = d.player;
        if (state.phase !== "play" || state.turn_player !== p) throw new Error("To nie Twoja tura.");
        if (!d.hand.includes(discardCard)) throw new Error("Tej karty nie masz na ręce.");
        const nm = newMelds(d);
        if (!d.openedBefore && nm.length && !openingOk(d))
            throw new Error(
                `Pierwsze wyłożenie: min. ${OPEN_MIN} pkt (masz ${draftPoints(d)}) i co najmniej jeden czysty sekwens. Cofnij albo dołóż układy.`,
            );
        const handAfter = d.hand.filter((c) => c !== discardCard);
        const tookDiscard = state.drew && state.drew.from === "discard";
        if (tookDiscard && !d.openedBefore && handAfter.length > 0)
            throw new Error("Kartę ze stosu przed wyłożeniem możesz wziąć tylko wtedy, gdy w tej turze schodzisz. Oddaj ją na stos (tracisz turę).");
        // Karta wzięta ze stosu musi w tej turze trafić na stół (wyłożona, dołożona albo w miejsce jokera)
        if (tookDiscard && !d.melds.some((m) => m.items.some((it) => it.c === state.drew.card)))
            throw new Error(`Kartę wziętą ze stosu (${label(state.drew.card)}) musisz w tej turze wyłożyć albo dołożyć do układu. Jeśli się nie da – „Cofnij wszystko” i oddaj ją na stos (tracisz turę).`);
        const s = clone(state);
        s.hands[p] = handAfter;
        s.melds = clone(d.melds);
        s.next_meld = d.nextId;
        if (nm.length && !s.opened.includes(p)) s.opened.push(p);
        s.discard.push(discardCard);
        s.drew = null;
        if (!handAfter.length) {
            s.phase = "round_end";
            s.winner = p;
        } else {
            s.phase = "draw";
            s.turn_player = nextPlayer(players, p);
        }
        return s;
    }

    // Wynik rozdania w formacie remik_rounds.cards: liczba kart na ręce (zwycięzca 0)
    const roundCards = (state, players) => Object.fromEntries(players.map((p) => [p, (state.hands[p] || []).length]));

    // Sortowanie ręki: kolor rosnąco ("suit") / malejąco ("suitDesc"), wartość rosnąco ("rank") / malejąco ("rankDesc"); jokery na końcu
    function sortHand(hand, mode = "suit") {
        const key = (c) => {
            if (isJoker(c)) return [9, 99, c];
            const p = parse(c);
            if (mode === "suit") return [SUIT_ORDER[p.suit], p.num, c];
            if (mode === "suitDesc") return [SUIT_ORDER[p.suit], -p.num, c];
            if (mode === "rankDesc") return [-p.num, SUIT_ORDER[p.suit], c];
            return [p.num, SUIT_ORDER[p.suit], c];
        };
        return hand.slice().sort((a, b) => {
            const ka = key(a);
            const kb = key(b);
            return ka[0] - kb[0] || ka[1] - kb[1] || (ka[2] < kb[2] ? -1 : 1);
        });
    }

    // Analiza kart z punktu widzenia gracza: tylko jawne informacje (własna ręka, układy na stole, stos).
    // Nieznane karty = talia + ręce rywali; każda z nich równie prawdopodobnie jest następną kartą z talii.
    // Zwraca { unknown, left: {"AH": 0..2, ..., "X": 0..2} }.
    const typeOf = (c) => (isJoker(c) ? "X" : c.slice(0, -1));
    function cardOdds(knownCards) {
        const left = {};
        for (const c of newDeck()) left[typeOf(c)] = (left[typeOf(c)] || 0) + 1;
        const seen = new Set();
        for (const c of knownCards) {
            if (seen.has(c)) continue;
            seen.add(c);
            left[typeOf(c)]--;
        }
        return { unknown: 106 - seen.size, left };
    }

    // Szansa, że w `draws` kolejnych kartach z puli `unknown` trafi się co najmniej jedna z `good` kart
    function chanceWithin(good, unknown, draws) {
        if (good <= 0 || unknown <= 0 || draws <= 0) return 0;
        let miss = 1;
        for (let i = 0; i < Math.min(draws, unknown); i++) miss *= Math.max(0, unknown - good - i) / (unknown - i);
        return 1 - miss;
    }

    const api = {
        cardOdds, chanceWithin, SUITS, RANKS,
        OPEN_MIN, SUIT_SYMBOL, newDeck, shuffle, isJoker, parse, label, rankName, rankValue,
        meldPoints, isClean, meldText, runOptions, setOptions, newMeldOptions, addOptions, swapJoker,
        deal, nextPlayer, drawFromDeck, drawFromDiscard, returnDiscard,
        startDraft, newMelds, draftPoints, openingOk, canTouchTable, draftMeld, draftAdd, draftSwap, draftFlipRun, displayItems, tableActions,
        finishTurn, roundCards, sortHand,
    };
    if (typeof module !== "undefined" && module.exports) module.exports = api;
    else root.RemikEngine = api;
})(typeof window !== "undefined" ? window : globalThis);
