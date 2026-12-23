/* eslint-disable no-param-reassign */
import {
  DeckStatisticsData,
  FirstHandWinrate,
  Winrate,
} from "../types/dbTypes";
import { InternalMatch } from "../types/match";
import { GameManaStats } from "./actionLogManaStats";
import { emptyFirstHandWinrate, openingHandCounts } from "./firstHandWinrates";
import { gameOnThePlay } from "./matchResults";

export const durationLabels = {
  short: "Under 3 min",
  medium: "3 to under 7 min",
  long: "7 min or more",
};

export const manaLabels = {
  turn1: "Missed turn 1 land drop",
  turn2: "Missed turn 2 land drop",
  turn3: "Missed turn 3 land drop",
  early: "Missed any of first 3 land drops",
  flood: "4+ lands in first 5 draws",
};

export function emptyWinrate(): Winrate {
  return { wins: 0, losses: 0 };
}

export function emptyDeckStatistics(): DeckStatisticsData {
  return {
    mulligans: {},
    matchups: {},
    duration: {},
    openingCurve: {},
    mana: {},
  };
}

function recordPlayDraw(
  records: Record<string, FirstHandWinrate>,
  key: string | number,
  outcome: keyof Winrate,
  onThePlay?: boolean
): void {
  if (!records[key]) records[key] = emptyFirstHandWinrate();
  const record = records[key];
  record.overall[outcome] += 1;
  if (onThePlay !== undefined)
    record[onThePlay ? "onThePlay" : "onTheDraw"][outcome] += 1;
}

function recordManaEvent(
  details: DeckStatisticsData,
  key: keyof typeof manaLabels,
  occurred: boolean,
  outcome: keyof Winrate
): void {
  if (!details.mana[key]) {
    details.mana[key] = { occurred: emptyWinrate(), otherwise: emptyWinrate() };
  }
  details.mana[key][occurred ? "occurred" : "otherwise"][outcome] += 1;
}

export function recordDeckGameStatistics(
  details: DeckStatisticsData,
  match: InternalMatch,
  gameNumber: number,
  opponentColors: number,
  mana?: GameManaStats
): void {
  const game = match.gameStats[gameNumber];
  if (!(game?.winner > 0)) return;
  const outcome = game.winner === match.player.seat ? "wins" : "losses";
  const onThePlay = gameOnThePlay(match, gameNumber);

  recordPlayDraw(details.matchups, opponentColors, outcome, onThePlay);

  if (Number.isFinite(game.time) && game.time > 0) {
    let bucket = "long";
    if (game.time < 180) bucket = "short";
    else if (game.time < 420) bucket = "medium";
    recordPlayDraw(details.duration, bucket, outcome, onThePlay);
  }

  const hand = game.handsDrawn?.[game.handsDrawn.length - 1];
  if (hand?.length) {
    recordPlayDraw(
      details.mulligans,
      Math.min(2, game.handsDrawn.length - 1),
      outcome,
      onThePlay
    );
    const counts = openingHandCounts(hand);
    if (counts) {
      const key = `${counts.lands},${counts.cheapSpells}`;
      if (!details.openingCurve[key])
        details.openingCurve[key] = emptyWinrate();
      details.openingCurve[key][outcome] += 1;
    }
  }

  if (mana) {
    (["turn1", "turn2", "turn3"] as const).forEach((key, index) => {
      const played = mana.earlyLandDrops[index];
      if (played !== undefined) recordManaEvent(details, key, !played, outcome);
    });
    if (mana.earlyLandDrops.length === 3) {
      recordManaEvent(
        details,
        "early",
        mana.earlyLandDrops.some((played) => !played),
        outcome
      );
    }
    if (mana.firstDraws.length === 5) {
      const counts = openingHandCounts(mana.firstDraws);
      if (counts) recordManaEvent(details, "flood", counts.lands >= 4, outcome);
    }
  }
}

export function sumWinrates(records: (Winrate | undefined)[]): Winrate {
  return records.reduce<Winrate>(
    (total, record) => ({
      wins: total.wins + (record?.wins || 0),
      losses: total.losses + (record?.losses || 0),
    }),
    emptyWinrate()
  );
}

export function winrateDifference(
  withCard: Winrate,
  withoutCard: Winrate
): number | undefined {
  const withGames = withCard.wins + withCard.losses;
  const withoutGames = withoutCard.wins + withoutCard.losses;
  if (!withGames || !withoutGames) return undefined;
  return Math.round(
    100 * (withCard.wins / withGames - withoutCard.wins / withoutGames)
  );
}
