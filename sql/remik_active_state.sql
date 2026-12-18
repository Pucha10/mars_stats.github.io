-- Remik na żywo: stan trwającego rozdania (jedno na grę). Uruchom raz w Supabase → SQL Editor.
create table if not exists public.remik_active_state (
    game_id     bigint primary key,
    version     integer     not null default 0,      -- zabezpieczenie przed nadpisaniem przez drugi telefon
    dealer      text        not null,
    turn_player text        not null,
    phase       text        not null,                -- draw | play | round_end
    hands       jsonb       not null,                -- {gracz: [karty]}
    deck        jsonb       not null,
    discard     jsonb       not null default '[]',   -- ostatnia = wierzch stosu
    melds       jsonb       not null default '[]',   -- układy na stole
    opened      jsonb       not null default '[]',   -- gracze po pierwszym wyłożeniu
    drew        jsonb,                               -- skąd gracz dobrał w tej turze
    winner      text,
    next_meld   integer     not null default 1,
    round_saved boolean     not null default false,
    updated_at  timestamptz not null default now()
);

alter table public.remik_active_state enable row level security;
drop policy if exists "remik_active_state anon all" on public.remik_active_state;
create policy "remik_active_state anon all" on public.remik_active_state
    for all to anon, authenticated using (true) with check (true);

-- zmiany na żywo między telefonami
do $$
begin
    alter publication supabase_realtime add table public.remik_active_state;
exception when duplicate_object then null;
end $$;
