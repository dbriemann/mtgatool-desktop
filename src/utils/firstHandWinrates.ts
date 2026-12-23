import { FirstHandWinrate, StatsDeck } from "../types/dbTypes";
import { InternalMatch } from "../types/match";
import { gameOnThePlay } from "./matchResults";
import database from "./mtga/database";

export function emptyFirstHandWinrate(): FirstHandWinrate {
  return {
    overall: { wins: 0, losses: 0 },
    onThePlay: { wins: 0, losses: 0 },
    onTheDraw: { wins: 0, losses: 0 },
  };
}

export function openingHandCounts(
  hand?: (number | null)[]
): { lands: number; cheapSpells: number } | undefined {
  if (!hand?.length) return undefined;

  const cards = hand.map((id) => (id ? database.card(id) : undefined));
  // Missing card metadata would otherwise bias the sample toward fewer lands.
  if (cards.some((card) => !card)) return undefined;
  const count = { lands: 0, cheapSpells: 0 };
  cards.forEach((card) => {
    if (card?.Types.toLowerCase().includes("land")) count.lands += 1;
    else if (card && card.Cmc <= 2) count.cheapSpells += 1;
  });
  return count;
}

export function recordFirstHandResult(
  deck: StatsDeck,
  match: InternalMatch,
  gameNumber: number
): void {
  const game = match.gameStats[gameNumber];
  if (!game || !(game.winner > 0)) return;

  const hand = game.handsDrawn?.[game.handsDrawn.length - 1];
  const counts = openingHandCounts(hand);
  if (!counts) return;
  const { lands } = counts;

  // The deck accumulator belongs to the calling statistics calculation.
  // eslint-disable-next-line no-param-reassign
  if (!deck.firstHandWinrates) deck.firstHandWinrates = {};
  const handWinrates = deck.firstHandWinrates;
  if (!handWinrates[lands]) handWinrates[lands] = emptyFirstHandWinrate();
  const record = handWinrates[lands];
  const outcome = game.winner === match.player.seat ? "wins" : "losses";
  record.overall[outcome] += 1;
  const onThePlay = gameOnThePlay(match, gameNumber);
  if (onThePlay !== undefined) {
    record[onThePlay ? "onThePlay" : "onTheDraw"][outcome] += 1;
  }
}
