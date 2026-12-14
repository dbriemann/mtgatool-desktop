import { PointerEvent, useMemo, useState } from "react";
import { useSelector } from "react-redux";

import { useCardArtCrop } from "../../../hooks/useCardImage";
import { AppState } from "../../../redux/stores/rendererStore";
import {
  ALL_TIME,
  CURRENT_SEASON,
  DATE_RANGES,
  DateRange,
  getActiveSeason,
  getDateBounds,
  SEASON_UNAVAILABLE,
} from "../../../utils/dateRanges";
import getEventExplorerSection from "../../../utils/getEventExplorerSection";
import getLocalSetting from "../../../utils/getLocalSetting";
import isLimitedEventId from "../../../utils/isLimitedEventId";
import {
  cumulativeWinrates,
  currentMatchStreak,
  matchRecord,
} from "../../../utils/matchResults";
import setLocalSetting from "../../../utils/setLocalSetting";
import DateRangeSelect from "../../ui/DateRangeSelect";
import FormatToggle, { MatchFormat } from "../../ui/FormatToggle";
import Section from "../../ui/Section";
import SegmentedToggle from "../../ui/SegmentedToggle";
import { MatchData } from "../history/convertDbMatchData";
import assignDeckHues from "./assignDeckHues";

// Rank class -> ordinal (matches the reader's rankClass ordering).
const RANK_ORDER: Record<string, number> = {
  Unranked: -1,
  Beginner: 0,
  Bronze: 1,
  Silver: 2,
  Gold: 3,
  Platinum: 4,
  Diamond: 5,
  Mythic: 6,
};

// Per-class label + badge colour, used for the y-axis and the rank-up badges.
const RANK_META: Record<number, { name: string; color: string }> = {
  0: { name: "Beginner", color: "#8a8f98" },
  1: { name: "Bronze", color: "#cd7f32" },
  2: { name: "Silver", color: "#bfc4c9" },
  3: { name: "Gold", color: "#f2c14e" },
  4: { name: "Platinum", color: "#7fd8d8" },
  5: { name: "Diamond", color: "#8ecae6" },
  6: { name: "Mythic", color: "#ff5a1f" },
};

// The player's rank class for a match, or null if unranked/unknown.
function matchClass(player: any): number | null {
  const cls =
    typeof player?.classValue === "number"
      ? player.classValue
      : RANK_ORDER[player?.rank];
  if (cls === undefined || cls === null || cls < 0) return null;
  return cls;
}

// A monotonic ladder score for a match's player rank (each class spans
// 4 tiers x ~6 steps = 24 units; higher is better).
function rankScore(player: any): number | null {
  const cls = matchClass(player);
  if (cls === null) return null;
  if (cls >= 6) return 6 * 24; // Mythic — top of the ladder
  const tier = typeof player?.tier === "number" ? player.tier : 4; // 4..1
  const step = typeof player?.step === "number" ? player.step : 0; // 0..~5
  return cls * 24 + (4 - tier) * 6 + step;
}

interface Bounds {
  start: number;
  end: number;
}

type ConstructedQueue = "All" | "Ranked" | "Play";
const CONSTRUCTED_QUEUES: [ConstructedQueue, string][] = [
  ["All", "All queues"],
  ["Ranked", "Ranked"],
  ["Play", "Play"],
];

interface TimelineRange {
  dateRange: DateRange;
  zoom: Bounds | null;
  queue: ConstructedQueue;
}

function readTimelineRange(): TimelineRange {
  try {
    const saved: {
      dateRange?: DateRange | "Last day";
      zoom?: Bounds | null;
      queue?: string;
    } = JSON.parse(getLocalSetting("timelineRange"));
    const preset =
      saved.dateRange === "Last day" ? "Last 24h" : saved.dateRange;
    const dateRange =
      preset && DATE_RANGES.includes(preset) ? preset : ALL_TIME;
    const { zoom } = saved;
    const queue = CONSTRUCTED_QUEUES.find(([value]) => value === saved.queue);
    return {
      dateRange,
      queue: queue?.[0] ?? "All",
      zoom:
        zoom &&
        Number.isFinite(zoom.start) &&
        Number.isFinite(zoom.end) &&
        zoom.start <= zoom.end
          ? zoom
          : null,
    };
  } catch {
    return { dateRange: ALL_TIME, zoom: null, queue: "All" };
  }
}

interface Pt {
  timestamp: number;
  y: number;
}

interface Marker {
  i: number;
  v: number;
  node: JSX.Element;
  title?: string;
}

// A colored background span covering point indices [i0, i1] (inclusive) — used
// to highlight which deck was played across each stretch of the timeline.
interface Band {
  i0: number;
  i1: number;
  color: string;
  name?: string;
  title?: string;
}

/** Vertical rule between two matches — a season reset, for now. */
interface Divider {
  i: number;
  label: string;
  title?: string;
}

// Inner vertical padding (percent) so the top/bottom gridline labels never clip.
const PAD = 8;

// Responsive line + area chart. Gridlines/labels are HTML (positioned by
// percent) so they never clip or stretch; only the line/area live in the SVG,
// which uses a non-scaling stroke to stay crisp under non-uniform scaling.
function LineChart({
  points,
  color,
  min,
  max,
  height = 200,
  yTicks = [],
  markers = [],
  bands = [],
  dividers = [],
  activeDeck,
  onBandHover,
  onZoom,
}: {
  points: Pt[];
  color: string;
  min: number;
  max: number;
  height?: number;
  yTicks?: { v: number; label: string }[];
  markers?: Marker[];
  bands?: Band[];
  dividers?: Divider[];
  activeDeck?: string | null;
  onBandHover?: (name: string | null) => void;
  onZoom: (bounds: Bounds) => void;
}): JSX.Element {
  const n = points.length;
  const span = max - min || 1;
  const xPct = (i: number): number => (n <= 1 ? 50 : (i / (n - 1)) * 100);
  const yPct = (v: number): number =>
    PAD + (1 - (v - min) / span) * (100 - PAD * 2);

  const path = points
    .map((p, i) => `${i === 0 ? "M" : "L"} ${xPct(i)} ${yPct(p.y)}`)
    .join(" ");
  const area = n > 1 ? `${path} L 100 100 L 0 100 Z` : "";

  const LABEL_W = 60;
  const [drag, setDrag] = useState<Bounds | null>(null);

  function position(event: PointerEvent<HTMLDivElement>): number {
    const { left, width } = event.currentTarget.getBoundingClientRect();
    return Math.max(0, Math.min(1, (event.clientX - left) / width));
  }

  function startDrag(event: PointerEvent<HTMLDivElement>): void {
    if (event.button !== 0 || !event.isPrimary || n < 2) return;
    const start = position(event);
    event.currentTarget.setPointerCapture(event.pointerId);
    setDrag({ start, end: start });
  }

  function endDrag(event: PointerEvent<HTMLDivElement>): void {
    if (!drag || !event.isPrimary) return;
    setDrag(null);
    const end = position(event);
    const { width } = event.currentTarget.getBoundingClientRect();
    if (Math.abs(end - drag.start) * width < 5) return;
    const first = Math.round(Math.min(drag.start, end) * (n - 1));
    const last = Math.round(Math.max(drag.start, end) * (n - 1));
    onZoom({ start: points[first].timestamp, end: points[last].timestamp });
  }

  return (
    <div
      style={{ position: "relative", height: `${height}px`, marginTop: "12px" }}
    >
      {yTicks.map((t) => (
        <div
          key={t.label}
          style={{
            position: "absolute",
            left: 0,
            right: 0,
            top: `${yPct(t.v)}%`,
          }}
        >
          <span
            style={{
              position: "absolute",
              left: 0,
              width: `${LABEL_W - 10}px`,
              transform: "translateY(-50%)",
              textAlign: "right",
              fontSize: "11px",
              color: "var(--color-text-dark)",
              whiteSpace: "nowrap",
            }}
          >
            {t.label}
          </span>
          <div
            style={{
              position: "absolute",
              left: `${LABEL_W}px`,
              right: 0,
              borderTop: "1px solid var(--color-line-sep)",
              opacity: 0.35,
            }}
          />
        </div>
      ))}

      <div
        onPointerDown={startDrag}
        onPointerMove={(event) => {
          if (drag && event.isPrimary) {
            setDrag({ start: drag.start, end: position(event) });
          }
        }}
        onPointerUp={endDrag}
        onLostPointerCapture={() => setDrag(null)}
        style={{
          position: "absolute",
          left: `${LABEL_W}px`,
          right: 0,
          top: 0,
          bottom: 0,
          overflow: "hidden",
          cursor: n > 1 ? "crosshair" : undefined,
          userSelect: "none",
        }}
      >
        {bands.map((b) => {
          const active = activeDeck && b.name === activeDeck;
          return (
            <div
              key={`band-${b.i0}`}
              title={b.title}
              onMouseEnter={() => onBandHover?.(b.name ?? null)}
              onMouseLeave={() => onBandHover?.(null)}
              style={{
                position: "absolute",
                left: `${(b.i0 / n) * 100}%`,
                width: `${((b.i1 - b.i0 + 1) / n) * 100}%`,
                top: 0,
                bottom: 0,
                background: b.color,
                opacity: active ? 0.42 : 0.16,
                transition: "opacity 0.12s ease-in-out",
              }}
            />
          );
        })}

        {/* Drawn over the bands but under the line, so a reset reads as a
            boundary between stretches rather than a data point. */}
        {dividers.map((d) => (
          <div
            key={`divider-${d.i}`}
            title={d.title}
            style={{
              position: "absolute",
              left: `${(d.i / n) * 100}%`,
              top: 0,
              bottom: 0,
              borderLeft: "2px dashed var(--color-text-dark)",
              opacity: 0.85,
              pointerEvents: "none",
            }}
          >
            <span
              style={{
                position: "absolute",
                top: "2px",
                left: "4px",
                fontSize: "10px",
                whiteSpace: "nowrap",
                color: "var(--color-text-dark)",
                fontFamily: "var(--main-font-name-it)",
              }}
            >
              {d.label}
            </span>
          </div>
        ))}

        <svg
          viewBox="0 0 100 100"
          preserveAspectRatio="none"
          style={{
            width: "100%",
            height: "100%",
            display: "block",
            overflow: "visible",
            pointerEvents: "none",
          }}
        >
          {n > 1 && <path d={area} fill={color} opacity={0.12} />}
          {n > 1 && (
            <path
              d={path}
              fill="none"
              stroke={color}
              strokeWidth={2.5}
              vectorEffect="non-scaling-stroke"
            />
          )}
          {n === 1 && (
            <circle
              cx={xPct(0)}
              cy={yPct(points[0].y)}
              r={3}
              fill={color}
              vectorEffect="non-scaling-stroke"
            />
          )}
        </svg>

        {markers.map((m) => (
          <div
            key={`${m.i}-${m.v}`}
            title={m.title}
            style={{
              position: "absolute",
              left: `${xPct(m.i)}%`,
              top: `${yPct(m.v)}%`,
              transform: "translate(-50%, -50%)",
              pointerEvents: "auto",
            }}
          >
            {m.node}
          </div>
        ))}
        {drag && (
          <div
            style={{
              position: "absolute",
              top: 0,
              bottom: 0,
              left: `${Math.min(drag.start, drag.end) * 100}%`,
              width: `${Math.abs(drag.end - drag.start) * 100}%`,
              background: "var(--color-text-link)",
              opacity: 0.3,
              pointerEvents: "none",
            }}
          />
        )}
      </div>
    </div>
  );
}

function RankBadge({ cls, tier }: { cls: number; tier?: number }): JSX.Element {
  const meta = RANK_META[cls] || RANK_META[0];
  // "B1", "G4", ... — Mythic has no tiers, just "M".
  const label = `${meta.name[0]}${cls >= 6 || !tier ? "" : tier}`;
  return (
    <div
      style={{
        width: "22px",
        height: "22px",
        borderRadius: "50%",
        background: meta.color,
        border: "2px solid var(--color-section)",
        boxShadow: "0 1px 4px rgba(0,0,0,0.5)",
        display: "flex",
        alignItems: "center",
        justifyContent: "center",
        fontSize: "10px",
        fontWeight: 700,
        color: "#1a1a1a",
      }}
    >
      {label}
    </div>
  );
}

function Stat({
  label,
  value,
  color,
}: {
  label: string;
  value: string;
  color?: string;
}) {
  return (
    <div style={{ textAlign: "center", minWidth: "110px" }}>
      <div style={{ fontSize: "28px", color: color || "var(--color-text)" }}>
        {value}
      </div>
      <div style={{ fontSize: "12px", color: "var(--color-text-dark)" }}>
        {label}
      </div>
    </div>
  );
}

interface DeckStat {
  name: string;
  games: number;
  wins: number;
  losses: number;
  draws: number;
  color: string;
  tileId: number;
  firstTs: number;
  lastTs: number;
  minCls: number | null;
  maxCls: number | null;
}

function deckWinRate({ wins, losses }: DeckStat): number {
  const decided = wins + losses;
  return decided ? (wins / decided) * 100 : 0;
}

// Right-column detail panel for the hovered (or top) deck.
function DeckPanel({ deck }: { deck?: DeckStat }): JSX.Element {
  const deckTileArt = useCardArtCrop(deck?.tileId);
  if (!deck) {
    return (
      <div style={{ padding: "16px", color: "var(--color-text-dark)" }}>
        No decided matches in this selection.
      </div>
    );
  }

  const { losses } = deck;
  const wr = deckWinRate(deck);
  const dateRange =
    deck.firstTs && deck.lastTs
      ? `${new Date(deck.firstTs).toLocaleDateString()} – ${new Date(
          deck.lastTs
        ).toLocaleDateString()}`
      : "—";
  let rankRange: string | null = null;
  if (deck.minCls !== null && deck.maxCls !== null) {
    const lo = RANK_META[deck.minCls]?.name;
    const hi = RANK_META[deck.maxCls]?.name;
    rankRange = deck.minCls === deck.maxCls ? lo : `${lo} → ${hi}`;
  }

  const row = (label: string, value: string) => (
    <div
      style={{ display: "flex", justifyContent: "space-between", gap: "8px" }}
    >
      <span style={{ color: "var(--color-text-dark)", fontSize: "13px" }}>
        {label}
      </span>
      <span style={{ color: "var(--color-text)", fontSize: "13px" }}>
        {value}
      </span>
    </div>
  );

  return (
    <div style={{ display: "flex", flexDirection: "column", gap: "12px" }}>
      <div
        style={{
          height: "72px",
          borderRadius: "4px",
          backgroundImage: `url(${deckTileArt})`,
          backgroundSize: "cover",
          backgroundPosition: "center",
          borderBottom: `3px solid ${deck.color}`,
        }}
      />
      <div style={{ color: "var(--color-text)", fontSize: "17px" }}>
        {deck.name}
      </div>
      <div style={{ display: "flex", alignItems: "baseline", gap: "8px" }}>
        <span
          style={{
            fontSize: "30px",
            color: wr >= 50 ? "var(--color-g)" : "var(--color-r)",
          }}
        >
          {wr.toFixed(0)}%
        </span>
        <span style={{ color: "var(--color-text-dark)" }}>
          {deck.wins}-{losses}
          {deck.draws ? `-${deck.draws} (W-L-D)` : ""}
        </span>
      </div>
      <div style={{ display: "flex", flexDirection: "column", gap: "6px" }}>
        {row("Games", `${deck.games}`)}
        {row("Played", dateRange)}
        {rankRange && row("Ranks", rankRange)}
      </div>
    </div>
  );
}

interface ViewTimelineProps {
  matchesData: MatchData[];
}

export default function ViewTimeline(props: ViewTimelineProps): JSX.Element {
  const { matchesData } = props;
  const [hoveredDeck, setHoveredDeck] = useState<string | null>(null);
  const [format, setFormat] = useState<MatchFormat>("constructed");
  const [{ dateRange, zoom, queue }, setRange] = useState(readTimelineRange);
  const showRankProgression = format === "limited" || queue !== "Play";
  const seasons = useSelector((state: AppState) => state.mainData.seasons);
  const activeSeason = getActiveSeason(seasons);

  function updateRange(next: TimelineRange): void {
    setRange(next);
    setLocalSetting("timelineRange", JSON.stringify(next));
    setHoveredDeck(null);
  }

  function applyZoom(next: Bounds): void {
    updateRange({ dateRange, zoom: next, queue });
  }

  const switchFormat = (next: MatchFormat): void => {
    setFormat(next);
    // The hovered deck belongs to the format we're leaving.
    setHoveredDeck(null);
  };

  const data = useMemo(() => {
    const bounds = getDateBounds(dateRange, activeSeason);
    const start = Math.max(bounds.start, zoom?.start ?? -Infinity);
    const end = zoom?.end ?? Infinity;
    const matches = (matchesData || [])
      .filter(
        (m) =>
          m.timestamp >= start &&
          m.timestamp <= end &&
          m.timestamp < bounds.end &&
          (format === "limited") === isLimitedEventId(m.eventId) &&
          (format === "limited" ||
            queue === "All" ||
            getEventExplorerSection(m.eventId) === queue)
      )
      .sort((a, b) => a.timestamp - b.timestamp);

    const { total, wins, losses, draws, winrate } = matchRecord(matches);
    const winrateSeries = cumulativeWinrates(matches).map(({ x, y }) => ({
      timestamp: matches[x].timestamp,
      y,
    }));

    // The played deck's name (playerDeckName is actually the player's name).
    const deckNameOf = (m: MatchData): string =>
      m.internalMatch?.playerDeck?.name || "Unknown deck";

    const matchDeckNames = matches.map(deckNameOf);
    // Matches without rank data are omitted from the rank chart, which can
    // make decks adjacent there that are separated on the win-rate chart.
    const rankedMatches = matches.filter(
      (match) => matchClass(match.internalMatch?.player) !== null
    );
    const deckHues = assignDeckHues(
      matchDeckNames,
      rankedMatches.map(deckNameOf)
    );

    // Per-deck stats for the legend + right-side panel.
    const deckMap = new Map<string, DeckStat>();
    matches.forEach((m) => {
      const name = deckNameOf(m);
      let d = deckMap.get(name);
      if (!d) {
        d = {
          name,
          games: 0,
          wins: 0,
          losses: 0,
          draws: 0,
          color: `hsl(${deckHues.get(name)}deg, 72%, 64%)`,
          tileId: m.internalMatch?.playerDeck?.deckTileId || 0,
          firstTs: m.timestamp,
          lastTs: m.timestamp,
          minCls: null,
          maxCls: null,
        };
        deckMap.set(name, d);
      }
      d.games += 1;
      if (m.playerWins > m.playerLosses) d.wins += 1;
      else if (m.playerWins < m.playerLosses) d.losses += 1;
      else d.draws += 1;
      d.firstTs = Math.min(d.firstTs, m.timestamp);
      d.lastTs = Math.max(d.lastTs, m.timestamp);
      const cls = matchClass(m.internalMatch?.player);
      if (cls !== null) {
        d.minCls = d.minCls === null ? cls : Math.min(d.minCls, cls);
        d.maxCls = d.maxCls === null ? cls : Math.max(d.maxCls, cls);
      }
    });
    const decks = [...deckMap.values()].sort((a, b) => b.games - a.games);
    // Keep the most-played deck first when win rates are tied.
    const topDeck = decks.reduce<DeckStat | undefined>((best, deck) => {
      if (deck.wins + deck.losses === 0) return best;
      return !best || deckWinRate(deck) > deckWinRate(best) ? deck : best;
    }, undefined);

    // Contiguous runs of the same deck -> highlight bands, in the coordinate
    // space of whichever series they annotate.
    const bandsFor = (names: string[]): Band[] => {
      const out: Band[] = [];
      let prev: string | null = null;
      names.forEach((name, i) => {
        if (name === prev) {
          out[out.length - 1].i1 = i;
        } else {
          out.push({
            i0: i,
            i1: i,
            name,
            color: deckMap.get(name)?.color || "var(--color-text-dark)",
            title: name,
          });
          prev = name;
        }
      });
      return out;
    };

    const deckBands = bandsFor(matchDeckNames);

    const seasonList = Object.values(seasons)
      .filter((s) => s.start > 0)
      .sort((a, b) => a.start - b.start);

    // Rank ladder over the matches that carry a rank, plus a badge each time
    // the rank class advances, plus deck bands and season dividers in
    // rank-series index space. The tab is already scoped to one format, so
    // this never mixes the Constructed and Limited ladders.
    const buildRankChart = (ms: MatchData[]) => {
      const series: Pt[] = [];
      const deckNames: string[] = [];
      const ups: Marker[] = [];
      let prevCls: number | null = null;
      let prevTierIdx: number | null = null;
      ms.forEach((m) => {
        const player = m.internalMatch?.player;
        const s = rankScore(player);
        const cls = matchClass(player);
        if (s === null || cls === null) return;
        // Tier is 4..1 (1 = highest); index it so bigger = better. Mythic has
        // no tiers — treat it as above every tier.
        const tier =
          typeof (player as any)?.tier === "number"
            ? ((player as any).tier as number)
            : null;
        const tierIdx = cls >= 6 ? 99 : 4 - (tier ?? 4);

        const idx = series.length;
        series.push({ timestamp: m.timestamp, y: s });
        deckNames.push(deckNameOf(m));

        // Badge every advance: a new class (Bronze -> Silver) or a new tier
        // within the class (Bronze 2 -> Bronze 1). Rank is captured at match
        // start, so the badge lands on the first match played AT the new rank.
        const classUp = prevCls !== null && cls > prevCls;
        const tierUp =
          prevCls !== null &&
          cls === prevCls &&
          prevTierIdx !== null &&
          tierIdx > prevTierIdx;
        if (classUp || tierUp) {
          const name = RANK_META[cls]?.name || "?";
          const tierLabel = cls >= 6 || tier === null ? "" : ` ${tier}`;
          ups.push({
            i: idx,
            v: s,
            node: <RankBadge cls={cls} tier={tier ?? undefined} />,
            title: `Ranked up to ${name}${tierLabel} · ${new Date(
              m.timestamp
            ).toLocaleDateString()}`,
          });
        }
        prevCls = cls;
        prevTierIdx = tierIdx;
      });

      const dividers: Divider[] = seasonList
        .map((season) => ({
          season,
          idx: series.findIndex((p) => p.timestamp >= season.start),
        }))
        .filter(({ idx }) => idx > 0)
        .map(({ season, idx }) => ({
          i: idx,
          label: `Season ${season.ordinal}`,
          title: `Season ${season.ordinal} started ${new Date(
            season.start
          ).toLocaleString()}`,
        }));

      return { series, ups, bands: bandsFor(deckNames), dividers };
    };

    const rank = buildRankChart(rankedMatches);

    // Current streak (from most recent).
    const { length: streak, wins: streakWin } = currentMatchStreak(matches);

    // Season resets. The x axis is match index, not time, so a season start
    // lands on the first match played after it — matches carry no seasonOrdinal
    // to key off, and a rank drop can't be used either (losing a tier looks the
    // same). Seasons only appear here once the client has reported them, so
    // older boundaries are simply absent rather than guessed at.
    const seasonDividers: Divider[] = seasonList
      .map((s) => {
        const idx = matches.findIndex((m) => m.timestamp >= s.start);
        return { season: s, idx };
      })
      // Not started yet, or began before any match we hold — nothing to divide.
      .filter(({ idx }) => idx > 0)
      .map(({ season, idx }) => ({
        i: idx,
        label: `Season ${season.ordinal}`,
        title: `Season ${season.ordinal} started ${new Date(
          season.start
        ).toLocaleString()}`,
      }));

    return {
      total,
      wins,
      losses,
      draws,
      winrate,
      winrateSeries,
      rank,
      deckBands,
      seasonDividers,
      decks,
      deckMap,
      topDeck,
      streak,
      streakWin,
    };
  }, [matchesData, seasons, format, dateRange, activeSeason, zoom, queue]);

  const rankMax = 6 * 24;
  const panelDeck =
    (hoveredDeck && data.deckMap.get(hoveredDeck)) || data.topDeck;

  return (
    <div style={{ padding: "0 16px" }}>
      {/* Full-width summary header, scoped (like everything below it) to the
          selected format. */}
      <Section
        style={{
          margin: "16px 0",
          padding: "20px",
          flexDirection: "column",
          gap: "16px",
        }}
      >
        <div
          style={{
            display: "flex",
            flexWrap: "wrap",
            alignItems: "center",
            gap: "12px",
          }}
        >
          <FormatToggle
            format={format}
            onChange={switchFormat}
            style={{ margin: 0 }}
          />
          {format === "constructed" && (
            <SegmentedToggle
              options={CONSTRUCTED_QUEUES}
              value={queue}
              style={{ margin: 0, maxWidth: "100%" }}
              onChange={(next) => updateRange({ dateRange, zoom, queue: next })}
            />
          )}
        </div>
        <div
          style={{
            display: "flex",
            alignItems: "center",
            flexWrap: "wrap",
            gap: "12px",
          }}
        >
          <DateRangeSelect<DateRange>
            options={DATE_RANGES}
            current={dateRange}
            onShowAll={() =>
              updateRange({
                dateRange: ALL_TIME,
                zoom: null,
                queue: format === "constructed" ? "All" : queue,
              })
            }
            onChange={(next) =>
              updateRange({ dateRange: next, zoom: null, queue })
            }
          />
          {zoom && (
            <span>
              Zoomed to {new Date(zoom.start).toLocaleString()} –{" "}
              {new Date(zoom.end).toLocaleString()}
            </span>
          )}
        </div>
        {data.total > 0 ? (
          <div
            style={{
              display: "flex",
              justifyContent: "space-around",
              flexWrap: "wrap",
              gap: "16px",
              width: "100%",
            }}
          >
            <Stat label="Matches" value={`${data.total}`} />
            <Stat
              label="Win rate"
              value={`${data.winrate.toFixed(1)}%`}
              color={data.winrate >= 50 ? "var(--color-g)" : "var(--color-r)"}
            />
            <Stat
              label="Record"
              value={`${data.wins}-${data.losses}${
                data.draws ? `-${data.draws} (W-L-D)` : ""
              }`}
            />
            <Stat
              label={
                data.streak
                  ? `${data.streakWin ? "Win" : "Loss"} streak`
                  : "Current streak"
              }
              value={`${data.streak}`}
              color={data.streakWin ? "var(--color-g)" : "var(--color-r)"}
            />
          </div>
        ) : (
          <div
            style={{
              padding: "16px",
              textAlign: "center",
              color: "var(--color-text-dark)",
            }}
          >
            {dateRange === CURRENT_SEASON && !activeSeason
              ? SEASON_UNAVAILABLE
              : `No ${
                  format === "limited" ? "Limited" : "Constructed"
                } matches in this range.`}
          </div>
        )}
      </Section>

      {/* Graphs (left) + deck detail (right) */}
      {data.total > 0 && (
        <div style={{ display: "flex", gap: "16px", alignItems: "flex-start" }}>
          <div style={{ flex: 1, minWidth: 0 }}>
            <Section
              style={{
                margin: "0 0 16px",
                padding: "16px",
                flexDirection: "column",
              }}
            >
              <div className="separator-title">Win rate over time</div>
              <div
                style={{ fontSize: "12px", color: "var(--color-text-dark)" }}
              >
                Drag across {showRankProgression ? "either chart" : "the chart"}{" "}
                to zoom. Hover over a deck band for its stats.
              </div>
              <LineChart
                points={data.winrateSeries}
                color="var(--color-g)"
                min={0}
                max={100}
                bands={data.deckBands}
                dividers={data.seasonDividers}
                activeDeck={hoveredDeck}
                onBandHover={setHoveredDeck}
                onZoom={applyZoom}
                yTicks={[
                  { v: 0, label: "0%" },
                  { v: 50, label: "50%" },
                  { v: 100, label: "100%" },
                ]}
              />
            </Section>

            {showRankProgression && (
              <Section
                style={{
                  margin: "0 0 16px",
                  padding: "16px",
                  flexDirection: "column",
                }}
              >
                <div className="separator-title">Rank progression</div>
                {data.rank.series.length > 0 ? (
                  <LineChart
                    points={data.rank.series}
                    color="var(--color-text-link)"
                    min={0}
                    max={rankMax}
                    bands={data.rank.bands}
                    dividers={data.rank.dividers}
                    activeDeck={hoveredDeck}
                    onBandHover={setHoveredDeck}
                    onZoom={applyZoom}
                    yTicks={[1, 2, 3, 4, 5, 6].map((cls) => ({
                      v: cls * 24,
                      label: RANK_META[cls].name,
                    }))}
                    markers={data.rank.ups}
                  />
                ) : (
                  <div
                    style={{
                      padding: "24px",
                      textAlign: "center",
                      color: "var(--color-text-dark)",
                    }}
                  >
                    Play ranked matches to see your rank climb here, with a
                    badge each time you advance a rank. (Rank is captured per
                    match going forward.)
                  </div>
                )}
              </Section>
            )}

            {data.decks.length > 0 && (
              <Section
                style={{
                  margin: "0 0 24px",
                  padding: "16px",
                  flexDirection: "column",
                }}
              >
                <div className="separator-title">Decks played</div>
                <div
                  style={{
                    display: "flex",
                    flexWrap: "wrap",
                    gap: "8px 20px",
                    marginTop: "10px",
                  }}
                >
                  {data.decks.map((d) => {
                    const wr = deckWinRate(d);
                    return (
                      <div
                        key={d.name}
                        onMouseEnter={() => setHoveredDeck(d.name)}
                        onMouseLeave={() => setHoveredDeck(null)}
                        style={{
                          display: "flex",
                          alignItems: "center",
                          gap: "8px",
                          cursor: "pointer",
                          opacity:
                            hoveredDeck && hoveredDeck !== d.name ? 0.5 : 1,
                        }}
                      >
                        <span
                          style={{
                            width: "12px",
                            height: "12px",
                            borderRadius: "3px",
                            background: d.color,
                            flexShrink: 0,
                          }}
                        />
                        <span style={{ color: "var(--color-text)" }}>
                          {d.name}
                        </span>
                        <span
                          style={{
                            color: "var(--color-text-dark)",
                            fontSize: "13px",
                          }}
                        >
                          {d.wins}-{d.losses}
                          {d.draws ? `-${d.draws} (W-L-D)` : ""} (
                          {wr.toFixed(0)}%)
                        </span>
                      </div>
                    );
                  })}
                </div>
              </Section>
            )}
          </div>

          <div
            style={{
              width: "260px",
              flexShrink: 0,
              display: "flex",
              flexDirection: "column",
              gap: "16px",
              position: "sticky",
              top: "16px",
            }}
          >
            {[
              {
                key: "top",
                title: hoveredDeck ? "Deck" : "Top deck",
                deck: panelDeck,
              },
              { key: "most-played", title: "Most played", deck: data.decks[0] },
            ].map(({ key, title, deck }) => (
              <Section
                key={key}
                style={{ margin: 0, padding: "16px", flexDirection: "column" }}
              >
                <div className="separator-title">{title}</div>
                <div style={{ marginTop: "10px" }}>
                  <DeckPanel deck={deck} />
                </div>
              </Section>
            ))}
          </div>
        </div>
      )}
    </div>
  );
}
