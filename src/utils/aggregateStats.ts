/* eslint-disable radix */
import { MatchData } from "../components/views/history/convertDbMatchData";
import { FACE_ROOM } from "../constants";
import { CardObject } from "../types";
import { CardWinrateData, StatsDeck, Winrate } from "../types/dbTypes";
import { Filters } from "../types/genericFilterTypes";
import { InternalMatch } from "../types/match";
import actionLogManaStats, { actionLogLines } from "./actionLogManaStats";
import cardsDb from "./cardsDb/cardsDbClient";
import {
  emptyDeckStatistics,
  emptyWinrate,
  recordDeckGameStatistics,
} from "./deckStatistics";
import { recordFirstHandResult } from "./firstHandWinrates";
import isLimitedEventId from "./isLimitedEventId";
import { currentMatchStreak } from "./matchResults";
import Colors from "./mtga/colors";
import database from "./mtga/database";
import doHistoryFilter from "./tables/doHistoryFilter";

export type { Winrate } from "../types/dbTypes";

// The statistics use synchronous card lookups. Populate their cache before
// aggregating deck history, including hands from older deck versions.
export async function loadStatsCards(matches: MatchData[]): Promise<void> {
  const ids = new Set<number>();
  matches.forEach(({ internalMatch }) => {
    const { playerDeck, gameStats } = internalMatch;
    playerDeck.mainDeck?.forEach((card) => ids.add(card.id));
    playerDeck.sideboard?.forEach((card) => ids.add(card.id));
    Object.values(gameStats).forEach((game) => {
      game?.deck?.mainDeck?.forEach((card) => ids.add(card.id));
      game?.cardsCast?.forEach((cast) => ids.add(cast.grpId));
      game?.handsDrawn?.forEach((hand) => hand?.forEach((id) => ids.add(id)));
      game?.sideboardChanges?.added?.forEach((id) => ids.add(id));
      game?.sideboardChanges?.removed?.forEach((id) => ids.add(id));
    });
    actionLogLines(internalMatch).forEach((line) => {
      if (
        line.type === "DRAW" &&
        line.seat === internalMatch.player.seat &&
        line.grpId
      )
        ids.add(line.grpId);
    });
  });
  await cardsDb.cards([...ids]);
}

function newCardWinrate(grpId: number): CardWinrateData {
  return {
    name: database.card(grpId)?.Name || "",
    wins: 0,
    losses: 0,
    turnsUsed: [],
    turnsFirstUsed: [],
    sidedIn: 0,
    sidedOut: 0,
    sideInWins: 0,
    sideInLosses: 0,
    sideOutWins: 0,
    sideOutLosses: 0,
    initHandWins: 0,
    initHandsLosses: 0,
    initHandCastGames: 0,
    initHandGamesWithCastData: 0,
    colors: {},
    mulligans: 0,
  };
}

function mainboardCounts(
  cards: CardObject[],
  resolve: (id: number) => number
): Map<number, number> {
  const counts = new Map<number, number>();
  cards.forEach((card) => {
    const id = resolve(card.id);
    counts.set(id, (counts.get(id) || 0) + card.quantity);
  });
  return counts;
}

function recordHandImpact(
  counts: Map<number, number>,
  openingHand: Set<number>,
  winrates: Record<number, CardWinrateData>,
  outcome: keyof Winrate
): void {
  counts.forEach((quantity, id) => {
    if (quantity <= 0) return;
    const record = winrates[id] || newCardWinrate(id);
    if (!record.handImpact)
      record.handImpact = {
        withCard: emptyWinrate(),
        withoutCard: emptyWinrate(),
      };
    record.handImpact[openingHand.has(id) ? "withCard" : "withoutCard"][
      outcome
    ] += 1;
    // eslint-disable-next-line no-param-reassign
    winrates[id] = record;
  });
}

function recordDeckMatchDetails(
  deck: StatsDeck,
  match: InternalMatch,
  opponentColors: number,
  resolveCard: (id: number) => number
): void {
  const details = deck.details || emptyDeckStatistics();
  // eslint-disable-next-line no-param-reassign
  deck.details = details;
  const manaStats = actionLogManaStats(match);
  let gameMainboard: Map<number, number> | undefined = mainboardCounts(
    match.playerDeck.mainDeck || [],
    resolveCard
  );
  let previousGame = -1;

  Object.keys(match.gameStats).forEach((key) => {
    const gameNumber = Number(key);
    const game = match.gameStats[gameNumber];
    if (!game || gameNumber !== previousGame + 1) gameMainboard = undefined;
    previousGame = gameNumber;
    if (!game) return;

    recordDeckGameStatistics(
      details,
      match,
      gameNumber,
      opponentColors,
      manaStats[gameNumber]
    );

    // A post-sideboard deck snapshot is authoritative. Older games may have
    // only the incremental changes relative to the preceding game.
    if (gameNumber > 0) {
      if (game.deck?.mainDeck?.length) {
        gameMainboard = mainboardCounts(game.deck.mainDeck, resolveCard);
      } else if (gameMainboard && game.sideboardChanges) {
        const counts = gameMainboard;
        game.sideboardChanges.added?.forEach((id) => {
          const card = resolveCard(id);
          counts.set(card, (counts.get(card) || 0) + 1);
        });
        game.sideboardChanges.removed?.forEach((id) => {
          const card = resolveCard(id);
          counts.set(card, (counts.get(card) || 0) - 1);
        });
      } else {
        gameMainboard = undefined;
      }
    }

    const hand = game.handsDrawn?.[game.handsDrawn.length - 1];
    if (
      gameMainboard &&
      game.winner > 0 &&
      hand?.length &&
      hand.every((id) => database.card(id))
    ) {
      recordHandImpact(
        gameMainboard,
        new Set(hand.map(resolveCard)),
        deck.cardWinrates,
        game.winner === match.player.seat ? "wins" : "losses"
      );
    }
  });
}

export interface AggregatedStats {
  decks: Record<string, string[]>; // Record<deckId, deckhash[]>
  deckIndex: Record<string, StatsDeck>; // Record<deckHash, dbDeck>
  eventsIndex: string[];
  myColorWinrates: Record<number, Winrate>;
  vsColorWinrates: Record<number, Winrate>;
  timePlayed: number;
  gamesWinrate: Winrate;
  matchesWinrate: Winrate;
  onThePlayWinrate: Winrate;
  onTheDrawWinrate: Winrate;
  /** Match record against each opponent rank class (Bronze..Mythic). */
  rankWinrates: Record<string, Winrate>;
  /** Best-of-three-and-up only: game 1 record vs post-sideboard record. */
  gameOneWinrate: Winrate;
  sidedWinrate: Winrate;
  bestWinStreak: number;
  currentStreak: { length: number; wins: boolean };
}

export default function aggregateStats(
  matchesList: MatchData[],
  matchFilters?: Filters<MatchData>,
  includeDeckDetails = true
): AggregatedStats {
  // Defaults
  const stats: AggregatedStats = {
    decks: {},
    deckIndex: {},
    eventsIndex: [],
    myColorWinrates: {},
    vsColorWinrates: {},
    timePlayed: 0,
    gamesWinrate: {
      wins: 0,
      losses: 0,
    },
    matchesWinrate: {
      wins: 0,
      losses: 0,
    },
    onThePlayWinrate: {
      wins: 0,
      losses: 0,
    },
    onTheDrawWinrate: {
      wins: 0,
      losses: 0,
    },
    rankWinrates: {},
    gameOneWinrate: { wins: 0, losses: 0 },
    sidedWinrate: { wins: 0, losses: 0 },
    bestWinStreak: 0,
    currentStreak: { length: 0, wins: false },
  };

  // Aggregate all matches
  const filtered = matchFilters
    ? doHistoryFilter(matchesList, matchFilters, undefined)
    : matchesList;

  const deckCardsGRPIds: Record<string, Record<string, number>> = {};

  function getSetGRPID(deckHash: string, grpId: number) {
    const card = database.card(grpId);
    // Arena records the door being cast, but decks and hands contain the full
    // Room. Resolve that identity before grouping printings by name.
    const cardGrpId =
      card?.LinkedFaceType === FACE_ROOM
        ? card.LinkedFaceGrpIds[0] || grpId
        : grpId;
    const cardName = database.card(cardGrpId)?.Name || "";
    if (!cardName) return cardGrpId;
    if (!deckCardsGRPIds[deckHash]) {
      deckCardsGRPIds[deckHash] = {};
    }
    if (!deckCardsGRPIds[deckHash][cardName]) {
      deckCardsGRPIds[deckHash][cardName] = cardGrpId;
      return cardGrpId;
    }
    return deckCardsGRPIds[deckHash][cardName];
  }

  filtered.forEach((match) => {
    const playerSeat = match.internalMatch.player.seat;
    const hasWon = match.playerWins > match.playerLosses;
    const hasLost = match.playerWins < match.playerLosses;

    if (hasWon) {
      stats.matchesWinrate.wins += 1;
    } else if (hasLost) {
      stats.matchesWinrate.losses += 1;
    }

    const oppRank = match.internalMatch.opponent?.rank || "Unranked";
    if (!stats.rankWinrates[oppRank]) {
      stats.rankWinrates[oppRank] = { wins: 0, losses: 0 };
    }
    if (hasWon) stats.rankWinrates[oppRank].wins += 1;
    else if (hasLost) stats.rankWinrates[oppRank].losses += 1;
    // stats.gamesWinrate.wins += match.playerWins;
    // stats.gamesWinrate.losses += match.playerLosses;

    const { playerDeck } = match.internalMatch;

    const pDecKColors = match.internalMatch.playerDeck.colors as
      | number[]
      | number;
    const playerColors = new Colors();
    if (typeof pDecKColors === "number") playerColors.addFromBits(pDecKColors);
    else playerColors.addFromArray(pDecKColors);

    // Matches saved before the oppDeck colour write-back fix carry a stale 0
    // (or empty array) inside the match; the row's own oppDeckColors was
    // computed correctly, so fall back to it rather than filing those under
    // colourless.
    const rawOppColors = match.internalMatch.oppDeck.colors as
      | number[]
      | number;
    const oppHasColors = Array.isArray(rawOppColors)
      ? rawOppColors.length > 0
      : !!rawOppColors;
    const oDecKColors = oppHasColors ? rawOppColors : match.oppDeckColors || 0;
    const oppColors = new Colors();
    if (typeof oDecKColors === "number") oppColors.addFromBits(oDecKColors);
    else oppColors.addFromArray(oDecKColors);

    let pColorBits = playerColors.getBits();
    let oColorBits = oppColors.getBits();

    if (pColorBits > 32) {
      pColorBits -= 32;
    }

    if (oColorBits > 32) {
      oColorBits -= 32;
    }

    if (!stats.myColorWinrates[pColorBits]) {
      stats.myColorWinrates[pColorBits] = {
        wins: 0,
        losses: 0,
      };
    }

    if (!stats.vsColorWinrates[oColorBits]) {
      stats.vsColorWinrates[oColorBits] = {
        wins: 0,
        losses: 0,
      };
    }

    if (!stats.eventsIndex.includes(match.eventId)) {
      stats.eventsIndex.push(match.eventId);
    }

    stats.timePlayed += match.duration;
    Object.keys(match.internalMatch.gameStats).forEach((gameNum) => {
      const game = match.internalMatch.gameStats[parseInt(gameNum)];

      if (game && game.winner > 0) {
        // Game 1 vs post-sideboard, where sideboarding exists at all.
        if (match.internalMatch.bestOf > 1) {
          const sideBucket =
            parseInt(gameNum) === 0 ? stats.gameOneWinrate : stats.sidedWinrate;
          if (game.winner === playerSeat) sideBucket.wins += 1;
          else sideBucket.losses += 1;
        }
        if (game.winner === playerSeat) {
          stats.myColorWinrates[pColorBits].wins += 1;
          stats.vsColorWinrates[oColorBits].wins += 1;
          stats.gamesWinrate.wins += 1;
          if (game.onThePlay === playerSeat) stats.onThePlayWinrate.wins += 1;
          if (game.onThePlay !== playerSeat) stats.onTheDrawWinrate.wins += 1;
        } else {
          stats.myColorWinrates[pColorBits].losses += 1;
          stats.vsColorWinrates[oColorBits].losses += 1;
          stats.gamesWinrate.losses += 1;
          if (game.onThePlay === playerSeat) stats.onThePlayWinrate.losses += 1;
          if (game.onThePlay !== playerSeat) stats.onTheDrawWinrate.losses += 1;
        }
      }
    });

    const deckHash = match.internalMatch.playerDeckHash;

    if (!stats.deckIndex[deckHash]) {
      const deckColors: any = playerDeck.colors;

      const dc =
        typeof deckColors !== "number"
          ? new Colors().addFromArray(deckColors || []).getBits()
          : playerDeck.colors || 0;

      // if (dc > 31 && dc !== 32) {
      //   dc -= 32;
      // }

      const commanders = playerDeck.commandZoneGRPIds
        ? playerDeck.commandZoneGRPIds.map((id) => {
            return {
              quantity: 1,
              id,
            };
          })
        : [];

      const companions = playerDeck.companionGRPId
        ? [
            {
              quantity: 1,
              id: playerDeck.companionGRPId,
            },
          ]
        : undefined;

      stats.deckIndex[deckHash] = {
        id: playerDeck.id,
        deckTileId: playerDeck.deckTileId,
        name: playerDeck.name,
        mainDeck: playerDeck.mainDeck,
        sideboard: playerDeck.sideboard,
        commanders,
        companions,
        colors: dc,
        playerId: match.uuid,
        deckHash: deckHash,
        matches: hasWon || hasLost ? { [match.matchId]: hasWon } : {},
        lastUsed: match.timestamp,
        limited: isLimitedEventId(match.eventId),
        stats: {
          gameWins: match.playerWins,
          gameLosses: match.playerLosses,
          matchWins: hasWon ? 1 : 0,
          matchLosses: hasLost ? 1 : 0,
          matchDraws: !hasWon && !hasLost ? 1 : 0,
        },
        totalGames: match.playerWins + match.playerLosses,
        cardWinrates: {},
        winrate:
          match.playerWins > 0
            ? (100 / (match.playerWins + match.playerLosses)) * match.playerWins
            : 0,
      };

      if (!stats.decks[playerDeck.id]) {
        stats.decks[playerDeck.id] = [deckHash];
      } else {
        stats.decks[playerDeck.id].push(deckHash);
      }
    } else {
      const deckToUpdate = stats.deckIndex[deckHash];
      deckToUpdate.limited =
        deckToUpdate.limited || isLimitedEventId(match.eventId);
      deckToUpdate.lastUsed =
        match.timestamp > deckToUpdate.lastUsed
          ? match.timestamp
          : deckToUpdate.lastUsed;
      deckToUpdate.stats.gameWins += match.playerWins;
      deckToUpdate.stats.gameLosses += match.playerLosses;
      deckToUpdate.stats.matchWins += hasWon ? 1 : 0;
      deckToUpdate.stats.matchLosses += hasLost ? 1 : 0;
      deckToUpdate.stats.matchDraws =
        (deckToUpdate.stats.matchDraws || 0) + (!hasWon && !hasLost ? 1 : 0);
      deckToUpdate.totalGames =
        deckToUpdate.stats.gameWins + deckToUpdate.stats.gameLosses;
      deckToUpdate.winrate =
        deckToUpdate.stats.gameWins > 0
          ? (100 / deckToUpdate.totalGames) * deckToUpdate.stats.gameWins
          : 0;
    }

    const deckStats = stats.deckIndex[deckHash];
    const winrates = deckStats.cardWinrates;
    if (includeDeckDetails) {
      recordDeckMatchDetails(deckStats, match.internalMatch, oColorBits, (id) =>
        getSetGRPID(deckHash, id)
      );
    }
    // Cards winrates
    let addDelta: number[] = [];
    let remDelta: number[] = [];
    Object.keys(match.internalMatch.gameStats).forEach((gameNumber) => {
      const game = match.internalMatch.gameStats[Number(gameNumber)];
      if (game) {
        recordFirstHandResult(
          deckStats,
          match.internalMatch,
          Number(gameNumber)
        );
        const gameCards: number[] = [];
        const wins = game.winner === playerSeat ? 1 : 0;
        const losses = game.winner > 0 && game.winner !== playerSeat ? 1 : 0;
        // For each card cast
        game.cardsCast?.forEach((cardCast) => {
          const { player, turn } = cardCast;
          const grpId = getSetGRPID(deckHash, cardCast.grpId);

          // Only if we casted it
          if (player == playerSeat) {
            // define
            if (!winrates[grpId]) winrates[grpId] = newCardWinrate(grpId);
            // Only once per card cast!
            if (!gameCards.includes(grpId)) {
              winrates[grpId].turnsFirstUsed.push(Math.ceil(turn / 2));
              winrates[grpId].wins += wins;
              winrates[grpId].losses += losses;

              if (!winrates[grpId].colors[oColorBits]) {
                winrates[grpId].colors[oColorBits] = {
                  wins: 0,
                  losses: 0,
                };
              }
              winrates[grpId].colors[oColorBits].wins += wins;
              winrates[grpId].colors[oColorBits].losses += losses;
              gameCards.push(grpId);
            }
            // Do this for every card cast in the game
            winrates[grpId].turnsUsed.push(Math.ceil(turn / 2));
          }
        });

        game.handsDrawn?.forEach((hand, index) => {
          // Initial hand
          if (hand) {
            if (index == game.handsDrawn.length - 1) {
              // Each game is one opening-hand sample for a card, even when
              // several copies or printings of it were in the hand.
              const openingHandCards = new Set<number>();
              hand.forEach((id) => {
                openingHandCards.add(getSetGRPID(deckHash, id));
              });
              openingHandCards.forEach((grpId) => {
                // define
                if (!winrates[grpId]) winrates[grpId] = newCardWinrate(grpId);
                winrates[grpId].initHandWins += wins;
                winrates[grpId].initHandsLosses += losses;
                if (Array.isArray(game.cardsCast)) {
                  winrates[grpId].initHandGamesWithCastData += wins + losses;
                  if (gameCards.includes(grpId)) {
                    winrates[grpId].initHandCastGames += wins + losses;
                  }
                }
              });
            } else {
              hand.forEach((id) => {
                const grpId = getSetGRPID(deckHash, id);
                if (!winrates[grpId]) winrates[grpId] = newCardWinrate(grpId);
                winrates[grpId].mulligans += 1;
              });
            }
          }
        });

        // Add the previos changes to the current ones
        addDelta = [...addDelta, ...(game.sideboardChanges?.added || [])];
        remDelta = [...remDelta, ...(game.sideboardChanges?.removed || [])];

        addDelta.forEach((id) => {
          const grpId = getSetGRPID(deckHash, id);
          // define
          if (!winrates[grpId]) winrates[grpId] = newCardWinrate(grpId);
          winrates[grpId].sidedIn += 1;
          // Only add if the card was used
          if (gameCards.includes(grpId)) {
            winrates[grpId].sideInWins += wins;
            winrates[grpId].sideInLosses += losses;
          }
        });
        remDelta.forEach((id) => {
          const grpId = getSetGRPID(deckHash, id);
          // define
          if (!winrates[grpId]) winrates[grpId] = newCardWinrate(grpId);
          winrates[grpId].sidedOut += 1;
          // Only add if the card was not used
          if (!gameCards.includes(grpId)) {
            winrates[grpId].sideOutWins += wins;
            winrates[grpId].sideOutLosses += losses;
          }
        });
      }
    });
  });

  // Streaks over the filtered stretch, in play order.
  const ordered = [...filtered].sort((a, b) => a.timestamp - b.timestamp);
  let run = 0;
  ordered.forEach((m) => {
    if (m.playerWins > m.playerLosses) {
      run += 1;
      stats.bestWinStreak = Math.max(stats.bestWinStreak, run);
    } else {
      run = 0;
    }
  });
  stats.currentStreak = currentMatchStreak(ordered);

  return stats;
}
