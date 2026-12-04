import { MatchData } from "../../components/views/history/convertDbMatchData";
import aggregateStats from "../aggregateStats";
import testSeedDatabase from "../testSeedDatabase";

testSeedDatabase();

function matchWithCasts(ids: number[], winner = 1): MatchData {
  return {
    uuid: "player",
    matchId: "match",
    timestamp: 1,
    duration: 60,
    eventId: "Play",
    playerWins: winner === 1 ? 1 : 0,
    playerLosses: winner === 2 ? 1 : 0,
    internalMatch: {
      player: { seat: 1 },
      opponent: { rank: "Gold" },
      playerDeckHash: "deck",
      playerDeck: {
        id: "deck",
        name: "Rooms",
        colors: 4,
        mainDeck: [{ id: 92196, quantity: 4 }],
        sideboard: [],
      },
      oppDeck: { colors: 1 },
      gameStats: [
        {
          winner,
          onThePlay: 1,
          cardsCast: ids.map((grpId, index) => ({
            grpId,
            player: 1,
            turn: 5 + index * 2,
          })),
          handsDrawn: [[92196]],
        },
      ],
    },
  } as unknown as MatchData;
}

it.each([92197, 92198, 92196])(
  "counts Room cast %i under the full card alongside its opening hand",
  (id) => {
    const { cardWinrates } = aggregateStats([matchWithCasts([id])]).deckIndex
      .deck;
    expect(Object.keys(cardWinrates)).toEqual(["92196"]);
    expect(cardWinrates[92196]).toMatchObject({
      wins: 1,
      losses: 0,
      initHandWins: 1,
      turnsFirstUsed: [3],
      turnsUsed: [3],
    });
  }
);

it("counts a game only once when both Room doors are cast", () => {
  const { cardWinrates } = aggregateStats([
    matchWithCasts([92197, 92198, 92197], 2),
  ]).deckIndex.deck;
  expect(Object.keys(cardWinrates)).toEqual(["92196"]);
  expect(cardWinrates[92196]).toMatchObject({
    wins: 0,
    losses: 1,
    initHandsLosses: 1,
    turnsFirstUsed: [3],
    turnsUsed: [3, 4, 5],
  });
});

it("excludes opponents' Room casts", () => {
  const match = matchWithCasts([92197]);
  match.internalMatch.gameStats[0]!.cardsCast[0].player = 2;
  const { cardWinrates } = aggregateStats([match]).deckIndex.deck;
  expect(cardWinrates[92196].wins).toBe(0);
  expect(cardWinrates[92196].initHandWins).toBe(1);
});

it("keeps a 0:0 draw out of win/loss statistics", () => {
  const match = matchWithCasts([92197], 0);
  match.internalMatch.bestOf = 3;
  const stats = aggregateStats([match]);

  expect(stats.deckIndex.deck.stats).toEqual({
    gameWins: 0,
    gameLosses: 0,
    matchWins: 0,
    matchLosses: 0,
    matchDraws: 1,
  });
  expect(stats.deckIndex.deck.winrate).toBe(0);
  expect(stats.deckIndex.deck.matches).toEqual({});
  expect(stats.matchesWinrate).toEqual({ wins: 0, losses: 0 });
  expect(stats.rankWinrates.Gold).toEqual({ wins: 0, losses: 0 });
  expect(stats.gamesWinrate).toEqual({ wins: 0, losses: 0 });
  expect(stats.myColorWinrates[4]).toEqual({ wins: 0, losses: 0 });
  expect(stats.vsColorWinrates[1]).toEqual({ wins: 0, losses: 0 });
  expect(stats.onThePlayWinrate).toEqual({ wins: 0, losses: 0 });
  expect(stats.onTheDrawWinrate).toEqual({ wins: 0, losses: 0 });
  expect(stats.gameOneWinrate).toEqual({ wins: 0, losses: 0 });
  expect(stats.deckIndex.deck.cardWinrates[92196]).toMatchObject({
    wins: 0,
    losses: 0,
    initHandWins: 0,
    initHandsLosses: 0,
  });
  expect(stats.currentStreak).toEqual({ length: 0, wins: false });
});

it.each([true, false])(
  "excludes draws when combining deck records (draw first: %s)",
  (drawFirst) => {
    const draw = matchWithCasts([], 0);
    const win = matchWithCasts([], 1);
    const loss = matchWithCasts([], 2);
    const stats = aggregateStats(
      drawFirst ? [draw, win, loss] : [win, loss, draw]
    );

    expect(stats.deckIndex.deck.stats).toEqual({
      gameWins: 1,
      gameLosses: 1,
      matchWins: 1,
      matchLosses: 1,
      matchDraws: 1,
    });
    expect(stats.deckIndex.deck.winrate).toBe(50);
    expect(stats.matchesWinrate).toEqual({ wins: 1, losses: 1 });
    expect(stats.rankWinrates.Gold).toEqual({ wins: 1, losses: 1 });
  }
);

it("does not count a tied best-of-three match as a loss", () => {
  const match = matchWithCasts([], 1);
  match.playerLosses = 1;
  const stats = aggregateStats([match]);

  expect(stats.deckIndex.deck.stats).toMatchObject({
    gameWins: 1,
    gameLosses: 1,
    matchWins: 0,
    matchLosses: 0,
    matchDraws: 1,
  });
  expect(stats.matchesWinrate).toEqual({ wins: 0, losses: 0 });
});
