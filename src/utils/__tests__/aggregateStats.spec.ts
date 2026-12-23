import { ActionLogLine } from "../../components/action-log-v2/types";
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
  expect(cardWinrates[92196].initHandCastGames).toBe(0);
});

it("counts a card once per opening-hand game and tracks casts in those games", () => {
  const win = matchWithCasts([92197, 92198]);
  win.internalMatch.gameStats[0].handsDrawn = [[92196, 92197, 92196]];
  const loss = matchWithCasts([], 2);
  const draw = matchWithCasts([92197], 0);
  const castAfterOpening = matchWithCasts([92197]);
  castAfterOpening.internalMatch.gameStats[0].handsDrawn = [[70504]];
  const missingCastData = matchWithCasts([]);
  Object.assign(missingCastData.internalMatch.gameStats[0], {
    cardsCast: undefined,
  });

  const { cardWinrates } = aggregateStats([
    win,
    loss,
    draw,
    castAfterOpening,
    missingCastData,
  ]).deckIndex.deck;
  expect(cardWinrates[92196]).toMatchObject({
    wins: 2,
    losses: 0,
    initHandWins: 2,
    initHandsLosses: 1,
    initHandCastGames: 1,
    initHandGamesWithCastData: 2,
  });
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

it("counts the last opening hand once per decided game, by land count and play order", () => {
  const match = matchWithCasts([]);
  const game = match.internalMatch.gameStats[0];
  const hand = [70504, 70504, 92196];
  match.internalMatch.toolVersion = 262400;
  match.internalMatch.gameStats = {
    0: { ...game, handsDrawn: [[92196], hand] },
    1: { ...game, winner: 2, onThePlay: 2, handsDrawn: [hand] },
    2: { ...game, winner: 0, handsDrawn: [hand] },
    3: { ...game, onThePlay: 0, handsDrawn: [hand] },
    4: { ...game, handsDrawn: [[92196]] },
    5: { ...game, handsDrawn: [[]] },
    6: { ...game, handsDrawn: [[70504, -1]] },
  };

  const otherVersion = matchWithCasts([]);
  otherVersion.internalMatch.playerDeckHash = "other-version";
  otherVersion.internalMatch.toolVersion = 262400;
  otherVersion.internalMatch.gameStats[0].handsDrawn = [[70503]];

  const { deckIndex } = aggregateStats([match, otherVersion]);
  expect(deckIndex.deck.firstHandWinrates).toEqual({
    0: {
      overall: { wins: 1, losses: 0 },
      onThePlay: { wins: 1, losses: 0 },
      onTheDraw: { wins: 0, losses: 0 },
    },
    2: {
      overall: { wins: 2, losses: 1 },
      onThePlay: { wins: 1, losses: 0 },
      onTheDraw: { wins: 0, losses: 1 },
    },
  });
  expect(deckIndex["other-version"].firstHandWinrates?.[1].overall).toEqual({
    wins: 1,
    losses: 0,
  });
});

it("uses the historical play/draw information for old records", () => {
  const match = matchWithCasts([]);
  match.internalMatch.toolVersion = 1;
  match.internalMatch.onThePlay = 2;
  const game = match.internalMatch.gameStats[0];
  match.internalMatch.gameStats = [
    { ...game, winner: 2 },
    { ...game, winner: 1 },
    { ...game, winner: 0 },
    { ...game, winner: 1 },
  ];
  const { firstHandWinrates } = aggregateStats([match]).deckIndex.deck;
  expect(firstHandWinrates?.[0]).toEqual({
    overall: { wins: 2, losses: 1 },
    onThePlay: { wins: 1, losses: 0 },
    onTheDraw: { wins: 0, losses: 1 },
  });
});

it("calculates hand impact only for games where a card was in the actual main deck", () => {
  const match = matchWithCasts([]);
  const room = 92196;
  const land = 70504;
  match.internalMatch.playerDeck.mainDeck = [
    { id: room, quantity: 4 },
    { id: land, quantity: 20 },
  ];
  const game = match.internalMatch.gameStats[0];
  match.internalMatch.gameStats = [
    { ...game, handsDrawn: [[room, room, land]] },
    {
      ...game,
      winner: 2,
      handsDrawn: [[land]],
      sideboardChanges: { added: [], removed: [] },
    },
    {
      ...game,
      winner: 2,
      handsDrawn: [[land]],
      sideboardChanges: { added: [], removed: [room, room, room, room] },
    },
    { ...game, handsDrawn: [[land]], deck: match.internalMatch.playerDeck },
    { ...game, handsDrawn: [[-1]], deck: match.internalMatch.playerDeck },
  ];
  const { cardWinrates } = aggregateStats([match]).deckIndex.deck;
  expect(cardWinrates[room].handImpact).toEqual({
    withCard: { wins: 1, losses: 0 },
    withoutCard: { wins: 1, losses: 1 },
  });
});

it("aggregates mulligans, opening curve, matchups, duration and recorded mana events by game", () => {
  const match = matchWithCasts([]);
  const game = match.internalMatch.gameStats[0];
  const lands = 70504;
  const cheapSpell = 12553;
  match.internalMatch.toolVersion = 262400;
  match.internalMatch.gameStats = [
    {
      ...game,
      time: 179,
      handsDrawn: [[lands], [lands, lands, cheapSpell, 92196]],
    },
    {
      ...game,
      winner: 2,
      onThePlay: 2,
      time: 420,
      handsDrawn: [[lands], [lands], [cheapSpell]],
    },
    { ...game, winner: 0, time: 180, handsDrawn: [[lands]] },
  ];
  const turn = (turnNumber: number, activePlayer: number): ActionLogLine => ({
    type: "TURN_INFO",
    subType: "BEGIN",
    seat: -1,
    timestamp: turnNumber,
    turnNumber,
    activePlayer,
  });
  const play: ActionLogLine = {
    type: "PLAY",
    seat: 1,
    timestamp: 0,
    grpId: lands,
  };
  const draw = (grpId: number): ActionLogLine => ({
    type: "DRAW",
    seat: 1,
    timestamp: 0,
    grpId,
  });
  match.internalMatch.actionLog = {
    version: 2,
    players: [],
    lines: [
      draw(cheapSpell), // pregame draw is excluded
      turn(1, 1),
      play,
      turn(2, 2),
      turn(3, 1),
      draw(lands),
      turn(4, 2),
      turn(5, 1),
      play,
      draw(lands),
      draw(cheapSpell),
      draw(lands),
      draw(lands),
      turn(6, 2),
      { type: "WIN", seat: 1, timestamp: 0 },
      turn(1, 2),
      turn(2, 1),
      turn(3, 2),
      { type: "WIN", seat: 2, timestamp: 0 },
      { type: "GAME_DRAW", seat: 0, timestamp: 0 },
    ],
  };
  const { details } = aggregateStats([match]).deckIndex.deck;
  expect(details?.mulligans[1].onThePlay).toEqual({ wins: 1, losses: 0 });
  expect(details?.mulligans[2].onTheDraw).toEqual({ wins: 0, losses: 1 });
  expect(details?.openingCurve).toEqual({
    "2,1": { wins: 1, losses: 0 },
    "0,1": { wins: 0, losses: 1 },
  });
  expect(details?.matchups[1].overall).toEqual({ wins: 1, losses: 1 });
  expect(details?.duration.short.overall).toEqual({ wins: 1, losses: 0 });
  expect(details?.duration.long.overall).toEqual({ wins: 0, losses: 1 });
  expect(details?.duration.medium).toBeUndefined();
  expect(details?.mana.turn1).toEqual({
    occurred: { wins: 0, losses: 1 },
    otherwise: { wins: 1, losses: 0 },
  });
  expect(details?.mana.turn2?.occurred).toEqual({ wins: 1, losses: 0 });
  expect(details?.mana.turn3?.otherwise).toEqual({ wins: 1, losses: 0 });
  expect(details?.mana.early?.occurred).toEqual({ wins: 1, losses: 0 });
  expect(details?.mana.flood?.occurred).toEqual({ wins: 1, losses: 0 });
});

it("omits mana metrics when a log cannot be matched reliably to its game results", () => {
  const match = matchWithCasts([]);
  match.internalMatch.actionLog = {
    version: 2,
    players: [],
    lines: [
      {
        type: "TURN_INFO",
        subType: "BEGIN",
        seat: -1,
        timestamp: 0,
        activePlayer: 1,
        turnNumber: 1,
      },
      {
        type: "TURN_INFO",
        subType: "BEGIN",
        seat: -1,
        timestamp: 1,
        activePlayer: 2,
        turnNumber: 2,
      },
      { type: "WIN", seat: 2, timestamp: 2 },
    ],
  };
  expect(aggregateStats([match]).deckIndex.deck.details?.mana).toEqual({});
});
