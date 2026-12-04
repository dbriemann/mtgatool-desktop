-- Draws remain in match/presence totals, but never in losses or win-rate denominators.
-- Replace the current functions without changing their visibility/access rules.


create or replace function public.get_player_profile(
  p_arena_id text default null,
  p_username text default null
)
returns jsonb
language sql
stable
security definer
set search_path to 'public'
as $function$
  with target as (
    -- An arena_id can be claimed by several logins; resolve to the one who
    -- used it most recently. If that person is private the whole lookup
    -- resolves to nothing — it does not fall through to older claimants.
    select user_id from (
      select a.user_id, a.last_seen_at
      from arena_accounts a
      where p_arena_id is not null and a.arena_id = p_arena_id
      order by a.last_seen_at desc
      limit 1
    ) latest_claimant
    union all
    -- Usernames are unique; display names are not. An exact username match
    -- must win over anyone else's display name (impersonation), and among
    -- display-name matches the oldest account wins, deterministically.
    select id from (
      select p.id
      from profiles p
      where p_username is not null
        and (lower(p.username) = lower(p_username)
          or lower(p.display_name) = lower(p_username))
      order by (lower(p.username) = lower(p_username)) desc, p.created_at asc
      limit 1
    ) by_name
    limit 1
  ),
  -- Which account represents this player: the pinned one, else their best
  -- ranked — the leaderboard picks the same way, so a row and the profile it
  -- links to never disagree. Most recently played breaks the last tie.
  visible as (
    select a.user_id, a.arena_id, a.last_seen_at
    from arena_accounts a
    join target t on a.user_id = t.user_id
    left join profiles pp on pp.id = t.user_id
    left join arena_ranks vr
      on vr.user_id = a.user_id and vr.arena_id = a.arena_id
    order by (a.arena_id = pp.visible_arena_id) desc nulls last,
             greatest(rank_score(vr.constructed), rank_score(vr.limited))
               desc nulls last,
             a.last_seen_at desc
    limit 1
  )
  select jsonb_build_object(
    'username', coalesce(p.display_name, p.username),
    'avatar_url', p.avatar_url,
    'supporter_tier', coalesce(p.supporter_tier, 0),
    'background', p.background,
    'socials', p.socials,
    'member_since', p.created_at,
    'last_seen', (select v.last_seen_at from visible v),
    'account', (
      select jsonb_build_object(
        -- The in-game name is written sparsely and the same arena_id can be
        -- claimed by several logins, so take the freshest name any claim has.
        'display_name', coalesce(a.display_name, (
          select a3.display_name
          from arena_accounts a3
          where a3.arena_id = a.arena_id
            and a3.display_name is not null
          order by a3.last_seen_at desc
          limit 1
        )),
        'constructed', r.constructed,
        'limited', r.limited,
        'ranks_updated_at', r.updated_at
      )
      from arena_accounts a
      left join arena_ranks r
        on r.user_id = a.user_id and r.arena_id = a.arena_id
      join visible v on a.user_id = v.user_id and a.arena_id = v.arena_id
    ),
    -- Match records over a rolling month, split by format side. The rank's
    -- own season totals reset with every season, so they say little right
    -- after a rollover.
    'recent_30d', (
      select jsonb_build_object(
        'constructed', jsonb_build_object(
          'wins',   count(*) filter (where not x.lim and x.won),
          'losses', count(*) filter (where not x.lim and x.lost),
          'draws', count(*) filter (where not x.lim and x.drawn)
        ),
        'limited', jsonb_build_object(
          'wins',   count(*) filter (where x.lim and x.won),
          'losses', count(*) filter (where x.lim and x.lost),
          'draws', count(*) filter (where x.lim and x.drawn)
        )
      )
      from (
        select (m.event_id ~* 'draft|sealed') as lim,
               (coalesce(m.player_wins, 0) > coalesce(m.player_losses, 0)) as won,
               (coalesce(m.player_wins, 0) < coalesce(m.player_losses, 0)) as lost,
               (coalesce(m.player_wins, 0) = coalesce(m.player_losses, 0)) as drawn
        from matches m
        join visible v on m.user_id = v.user_id and m.arena_id = v.arena_id
        where m.played_at > now() - interval '30 days'
          and not exists (
            select 1 from deleted_matches dm
            where dm.user_id = m.user_id and dm.match_id = m.match_id
          )
      ) x
    ),
    'format_counts', (
      select coalesce(jsonb_object_agg(x.event_id, x.n), '{}'::jsonb)
      from (
        select m.event_id, count(*) as n
        from matches m
        join visible v on m.user_id = v.user_id and m.arena_id = v.arena_id
        -- a null event_id would sink jsonb_object_agg (and the whole call)
        where m.event_id is not null
          and not exists (
            select 1 from deleted_matches dm
            where dm.user_id = m.user_id and dm.match_id = m.match_id
          )
        group by m.event_id
      ) x
    )
  )
  from target t
  left join profiles p on p.id = t.user_id
  where coalesce(p.is_private, false) = false;
$function$;


create or replace function public.get_player_decks(
  p_arena_id text default null,
  p_username text default null
)
returns jsonb
language sql
security definer
set search_path = public
stable
as $$
  with target as (
    select user_id from (
      select a.user_id, a.last_seen_at
      from arena_accounts a
      where p_arena_id is not null and a.arena_id = p_arena_id
      order by a.last_seen_at desc
      limit 1
    ) latest_claimant
    union all
    -- Usernames are unique; display names are not. An exact username match
    -- must win over anyone else's display name (impersonation), and among
    -- display-name matches the oldest account wins, deterministically.
    select id from (
      select p.id
      from profiles p
      where p_username is not null
        and (lower(p.username) = lower(p_username)
          or lower(p.display_name) = lower(p_username))
      order by (lower(p.username) = lower(p_username)) desc, p.created_at asc
      limit 1
    ) by_name
    limit 1
  ),
  -- Which account represents this player: the pinned one, else their best
  -- ranked — the leaderboard picks the same way, so a row and the profile it
  -- links to never disagree. Most recently played breaks the last tie.
  visible as (
    select a.user_id, a.arena_id
    from arena_accounts a
    join target t on a.user_id = t.user_id
    left join profiles pp on pp.id = t.user_id
    left join arena_ranks vr
      on vr.user_id = a.user_id and vr.arena_id = a.arena_id
    order by (a.arena_id = pp.visible_arena_id) desc nulls last,
             greatest(rank_score(vr.constructed), rank_score(vr.limited))
               desc nulls last,
             a.last_seen_at desc
    limit 1
  ),
  viewer as (
    select exists (
      select 1
      from entitlements e
      where e.user_id = auth.uid()
        and e.active
        and e.tier >= 2
        and (e.expires_at is null or e.expires_at > now())
    ) as full_access
  )
  select jsonb_build_object(
    'full_access', (select full_access from viewer),
    'decks', case when (select full_access from viewer) then coalesce((
      select jsonb_agg(deck_json order by score desc)
      from (
        select g.score,
               jsonb_build_object(
                 'id', g.deck_key,
                 'games', g.games,
                 'wins', g.wins,
                 'draws', g.draws,
                 'last_played', g.last_played,
                 -- The latest version's snapshot; the record above spans
                 -- every version of the deck.
                 'deck', lm.internal_match -> 'playerDeck'
               ) as deck_json
        from (
          -- One row per DECK, not per version: sideboard tweaks change the
          -- hash but keep the Arena deck id, so group on the id (hash only
          -- for old rows that never stored one). Top 5 by the Wilson lower
          -- bound (z=1.96) of the match winrate — the same score the Home
          -- tab ranks top decks with, so a single good night cannot outrank
          -- a deck with forty games behind it.
          select counts.deck_key, counts.games, counts.wins, counts.draws, counts.last_played,
                 coalesce(((counts.wins::numeric / nullif(counts.games - counts.draws, 0))
                   + 1.9208 / nullif(counts.games - counts.draws, 0)
                   - 1.96 * sqrt(((counts.wins::numeric / nullif(counts.games - counts.draws, 0))
                       * (1 - counts.wins::numeric / nullif(counts.games - counts.draws, 0))
                       + 0.9604 / nullif(counts.games - counts.draws, 0)) / nullif(counts.games - counts.draws, 0)))
                 / (1 + 3.8416 / nullif(counts.games - counts.draws, 0)), 0) as score
          from (
            -- nullif: a failed parse can store an EMPTY deck id/hash, which
            -- would aggregate into a nameless, cardless "deck".
            select nullif(coalesce(m.player_deck_id, m.player_deck_hash), '') as deck_key,
                   count(*) as games,
                   count(*) filter (where coalesce(m.player_wins, 0) > coalesce(m.player_losses, 0)) as wins,
                   count(*) filter (where coalesce(m.player_wins, 0) = coalesce(m.player_losses, 0)) as draws,
                   max(m.played_at) as last_played
            from matches m
            join visible v on m.user_id = v.user_id and m.arena_id = v.arena_id
            where nullif(coalesce(m.player_deck_id, m.player_deck_hash), '') is not null
              and not exists (
                select 1 from deleted_matches dm
                where dm.user_id = m.user_id and dm.match_id = m.match_id
              )
            group by nullif(coalesce(m.player_deck_id, m.player_deck_hash), '')
          ) counts
          order by score desc
          limit 5
        ) g
        join lateral (
          select m2.internal_match
          from matches m2
          join visible v2 on m2.user_id = v2.user_id and m2.arena_id = v2.arena_id
          where coalesce(m2.player_deck_id, m2.player_deck_hash) = g.deck_key
            and not exists (
              select 1 from deleted_matches dm
              where dm.user_id = m2.user_id and dm.match_id = m2.match_id
            )
          order by m2.played_at desc nulls last
          limit 1
        ) lm on true
        -- A snapshot with no cards cannot be shown or opened; skip it.
        where jsonb_array_length(
          coalesce(lm.internal_match -> 'playerDeck' -> 'mainDeck', '[]'::jsonb)
        ) > 0
      ) rows_
    ), '[]'::jsonb) else '[]'::jsonb end
  )
  from target t
  left join profiles p on p.id = t.user_id
  where coalesce(p.is_private, false) = false;
$$;



create or replace function public.get_shared_deck(p_share_id text)
returns jsonb
language sql
security definer
set search_path = public
stable
as $$
  select jsonb_build_object(
    'deck', sd.deck,
    'updated_at', sd.updated_at,
    'deck_id', case
      when coalesce(p.is_private, false) then null
      else sd.deck_id
    end,
    'owner', case
      when coalesce(p.is_private, false) then jsonb_build_object(
        'username', null,
        'avatar_url', null,
        'supporter_tier', coalesce(p.supporter_tier, 0)
      )
      else jsonb_build_object(
        'username', coalesce(p.display_name, p.username),
        'avatar_url', p.avatar_url,
        'supporter_tier', coalesce(p.supporter_tier, 0)
      )
    end,
    'winrate', case
      when sd.include_winrate then (
        select jsonb_build_object(
          'wins', count(*) filter (
            where coalesce(m.player_wins, 0) > coalesce(m.player_losses, 0)
          ),
          'draws', count(*) filter (
            where coalesce(m.player_wins, 0) = coalesce(m.player_losses, 0)
          ),
          'losses', count(*) filter (
            where coalesce(m.player_wins, 0) < coalesce(m.player_losses, 0)
          )
        )
        from matches m
        where m.user_id = sd.user_id and m.player_deck_id = sd.deck_id
      )
      else null
    end
  )
  from shared_decks sd
  left join profiles p on p.id = sd.user_id
  where sd.share_id = p_share_id;
$$;


drop materialized view if exists public.explore_decks;

create materialized view public.explore_decks as
select
  m.event_id,
  m.player_deck_hash                                               as deck_hash,
  count(*)::int                                                    as games,
  count(*) filter (
    where coalesce(m.player_wins, 0) > coalesce(m.player_losses, 0)
  )::int                                                           as wins,
  count(*) filter (
    where coalesce(m.player_wins, 0) < coalesce(m.player_losses, 0)
  )::int                                                           as losses,
  count(distinct m.user_id)::int                                   as pilots,
  coalesce(round(
    100.0 * count(*) filter (
      where coalesce(m.player_wins, 0) > coalesce(m.player_losses, 0)
    ) / nullif(count(*) filter (
      where coalesce(m.player_wins, 0) <> coalesce(m.player_losses, 0)
    ), 0)
  , 1), 0)::float8                                                     as winrate,
  (array_agg(m.internal_match -> 'playerDeck'
     order by m.played_at desc nulls last))[1]                     as deck,
  (array_agg(m.player_deck_colors
     order by m.played_at desc nulls last)
     filter (where m.player_deck_colors is not null))[1]           as colors,
  max(m.played_at)                                                 as last_played
from public.matches m
where m.event_id is not null
  and m.player_deck_hash is not null
  and m.player_deck_hash <> ''
  -- Drop matches whose decklist was never captured; these all collapse onto the
  -- sha1 of the empty string and would otherwise dominate the view.
  and jsonb_array_length(m.internal_match -> 'playerDeck' -> 'mainDeck') > 0
group by m.event_id, m.player_deck_hash
having count(*) >= 5;

-- Unique index enables CONCURRENT (non-blocking) refresh; event index for reads.
create unique index explore_decks_pk
  on public.explore_decks (event_id, deck_hash);
create index explore_decks_event_idx
  on public.explore_decks (event_id);

-- Aggregates only -> safe to read publicly via PostgREST.
grant select on public.explore_decks to anon, authenticated;


drop materialized view if exists public.explore_meta_cards;

create materialized view public.explore_meta_cards as
with observed as (
  select
    m.event_id,
    m.match_id,
    m.played_at,
    coalesce(m.player_wins, 0) > coalesce(m.player_losses, 0) as player_won,
    coalesce(m.player_wins, 0) < coalesce(m.player_losses, 0) as player_lost,
    c.grpid
  from public.matches m
  join public.explore_meta_events e on e.event_id = m.event_id
  cross join lateral (
    -- distinct: a card seen in several games of one match counts once
    select distinct (v)::int as grpid
    from jsonb_array_elements_text(
      m.internal_match -> 'opponent' -> 'cardsUsed'
    ) v
  ) c
)
select
  o.event_id,
  o.grpid,
  count(distinct o.match_id)::int                                  as seen_in,
  e.observed_matches,
  round(
    100.0 * count(distinct o.match_id) / nullif(e.observed_matches, 0)
  , 1)::float8                                                     as presence,
  -- from the perspective of the deck that played the card
  count(*) filter (where o.player_lost)::int                    as wins,
  count(*) filter (where o.player_won)::int                        as losses,
  coalesce(round(
    100.0 * count(*) filter (where o.player_lost) / nullif(count(*) filter (where o.player_won or o.player_lost), 0)
  , 1), 0)::float8                                                 as winrate,
  max(o.played_at)                                                 as last_seen
from observed o
join public.explore_meta_events e on e.event_id = o.event_id
group by o.event_id, o.grpid, e.observed_matches
having count(distinct o.match_id) >= 5;

create unique index explore_meta_cards_pk
  on public.explore_meta_cards (event_id, grpid);
create index explore_meta_cards_event_idx
  on public.explore_meta_cards (event_id, seen_in desc);

-- Aggregates only, no user_id / names / match rows -> safe to read publicly.
grant select on public.explore_meta_events to anon, authenticated;
grant select on public.explore_meta_cards  to anon, authenticated;
