// Strona główna: na kafelkach liczba gier (i gier w toku) prosto z Supabase.
const plural = (n, one, few, many) =>
    n === 1 ? one : n % 10 >= 2 && n % 10 <= 4 && (n % 100 < 10 || n % 100 >= 20) ? few : many;

async function countRows(table, filter = "") {
    const res = await fetch(`${SUPABASE_URL}/rest/v1/${table}?select=id${filter}`, {
        method: "HEAD",
        headers: {
            apikey: SUPABASE_KEY,
            Authorization: `Bearer ${SUPABASE_KEY}`,
            Prefer: "count=exact",
        },
    });
    if (!res.ok) throw new Error(res.statusText);
    const range = res.headers.get("content-range") || "";
    const total = Number(range.split("/")[1]);
    if (!Number.isFinite(total)) throw new Error("brak licznika");
    return total;
}

async function fillTile(tile) {
    const table = tile.dataset.table;
    const box = tile.querySelector(".tile-stat");
    try {
        const [all, live] = await Promise.all([
            countRows(table),
            tile.dataset.live ? countRows(table, "&status=eq.ongoing") : Promise.resolve(0),
        ]);
        box.innerHTML =
            `<span>${all} ${plural(all, "gra", "gry", "gier")}</span>` +
            (live ? `<span class="live">● ${live} w toku</span>` : "");
        return all;
    } catch (err) {
        console.warn(`Licznik ${table}:`, err);
        return 0;
    }
}

(async () => {
    const tiles = [...document.querySelectorAll(".tile[data-table]")];
    const counts = await Promise.all(tiles.map(fillTile));
    const total = counts.reduce((a, b) => a + b, 0);
    if (total)
        document.getElementById("home-total").innerHTML =
            `Razem <b>${total}</b> ${plural(total, "rozegrana gra", "rozegrane gry", "rozegranych gier")} w ${tiles.length} grach.`;
})();
