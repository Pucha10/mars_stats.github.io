// Wspólne funkcje interfejsu dla stron gier (Remik, Tysiąc)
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
