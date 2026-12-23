import { act, fireEvent, render, screen, within } from "@testing-library/react";
import { createMemoryHistory } from "history";
import { Provider } from "react-redux";
import { Route, Router } from "react-router-dom";

import { setFullStats } from "../../../../redux/slices/mainDataSlice";
import store from "../../../../redux/stores/rendererStore";
import { CardWinrateData, StatsDeck } from "../../../../types/dbTypes";
import aggregateStats from "../../../../utils/aggregateStats";
import setLocalSetting from "../../../../utils/setLocalSetting";
import testSeedDatabase from "../../../../utils/testSeedDatabase";
import CardsWinratesView from "../CardsWinrateView";
import DeckView from "../DeckView";

jest.mock("../../../CardTile", () => () => null);
jest.mock("../../../../hooks/useCardImage", () => ({
  __esModule: true,
  default: () => "",
  useCardArtCrop: () => "",
}));
jest.mock("../../../../hooks/useSavedDecks", () => {
  const decks = [{ deckId: "deck", name: "Deck", tileId: 0, piles: [] }];
  return () => decks;
});

function version(deckHash: string, lastUsed: number, won: boolean): StatsDeck {
  const record = {
    overall: { wins: won ? 2 : 0, losses: won ? 0 : 1 },
    onThePlay: { wins: won ? 2 : 0, losses: 0 },
    onTheDraw: { wins: 0, losses: won ? 0 : 1 },
  };
  return {
    id: "deck",
    deckHash,
    playerId: "player",
    name: "Deck",
    deckTileId: 0,
    mainDeck: [],
    sideboard: [],
    matches: {},
    colors: 0,
    lastUsed,
    totalGames: won ? 2 : 1,
    stats: {
      gameWins: record.overall.wins,
      gameLosses: record.overall.losses,
      matchWins: record.overall.wins,
      matchLosses: record.overall.losses,
    },
    cardWinrates: {},
    firstHandWinrates: {
      2: record,
    },
    details: {
      mulligans: { 0: record },
      matchups: { 1: record },
      duration: { short: record },
      openingCurve: { "2,1": record.overall },
      mana: {
        turn1: { occurred: record.overall, otherwise: { wins: 0, losses: 0 } },
      },
    },
    winrate: won ? 100 : 0,
  };
}

beforeEach(() => setLocalSetting("deckStatisticsVersions", "{}"));

function landRow(lands: number) {
  const table = screen.getByRole("table", { name: "First Hand" });
  return within(table).getByRole("row", { name: new RegExp(`^${lands} `) });
}

it("restores a deck version by hash and combines game counts for All versions", () => {
  const first = version("first", 1000, true);
  const second = version("second", 2000, false);
  const fullStats = aggregateStats([]);
  fullStats.decks.deck = ["first", "second"];
  fullStats.deckIndex = { first, second };
  const view = () => (
    <CardsWinratesView
      dbDeck={second}
      fullStats={fullStats}
      setRegularView={jest.fn()}
    />
  );

  const { unmount } = render(view());
  expect(screen.getByText("Deck Statistics")).toBeTruthy();
  expect(screen.getByText("Card Winrates")).toBeTruthy();
  expect(landRow(2)).toHaveTextContent("0% (1)");
  fireEvent.click(screen.getByRole("button", { name: /^v2/ }));
  fireEvent.click(screen.getByRole("button", { name: /^v1/ }));
  expect(landRow(2)).toHaveTextContent("100% (2)");
  unmount();

  const restored = render(view());
  expect(screen.getByRole("button", { name: /^v1/ })).toBeTruthy();
  expect(landRow(2)).toHaveTextContent("100% (2)");
  restored.unmount();

  // The chosen deck becomes the latest version in the dropdown.
  first.lastUsed = 3000;
  const revisited = render(view());
  expect(screen.getByRole("button", { name: /^v2/ })).toBeTruthy();
  expect(landRow(2)).toHaveTextContent("100% (2)");
  fireEvent.click(screen.getByRole("button", { name: /^v2/ }));
  fireEvent.click(screen.getByRole("button", { name: /^All versions/ }));
  const cells = within(landRow(2)).getAllByRole("cell");
  expect(cells[0]).toHaveTextContent("67% (3)");
  expect(cells[1]).toHaveTextContent("100% (2)");
  expect(cells[2]).toHaveTextContent("0% (1)");
  expect(landRow(3)).toHaveTextContent("—");
  const mulligans = screen.getByRole("table", { name: "Mulligan Winrates" });
  expect(within(mulligans).getByRole("row", { name: /^0 / })).toHaveTextContent(
    "67% (3)"
  );
  expect(screen.getByRole("table", { name: "Matchups" })).toHaveTextContent(
    "Mono White"
  );
  expect(screen.getByRole("table", { name: "Matchups" })).toHaveTextContent(
    "67% (3)"
  );
  expect(
    screen.getByRole("table", { name: "Game Duration" })
  ).toHaveTextContent("67% (3)");
  expect(
    screen.getByRole("table", { name: "Opening-Hand Mana Curve" })
  ).toHaveTextContent("67% (3)");
  expect(
    screen.getByRole("table", { name: "Mana Consistency" })
  ).toHaveTextContent("100% (3/3)");
  expect(
    screen.getByRole("table", { name: "Deck Version Comparison" })
  ).toHaveTextContent("+100 pp");
  revisited.unmount();

  render(view());
  expect(screen.getByRole("button", { name: /^All versions/ })).toBeTruthy();
  expect(landRow(2)).toHaveTextContent("67% (3)");
});

it("shows the distinct opening-hand game count and casts among those games", () => {
  testSeedDatabase();
  const first = version("first", 1000, true);
  const second = version("second", 2000, false);
  const record: CardWinrateData = {
    name: "Unholy Annex // Ritual Chamber",
    wins: 1,
    losses: 0,
    turnsUsed: [3],
    turnsFirstUsed: [3],
    sidedIn: 0,
    sidedOut: 0,
    sideInWins: 0,
    sideInLosses: 0,
    sideOutWins: 0,
    sideOutLosses: 0,
    initHandWins: 3,
    initHandsLosses: 1,
    initHandCastGames: 1,
    initHandGamesWithCastData: 4,
    handImpact: {
      withCard: { wins: 3, losses: 1 },
      withoutCard: { wins: 1, losses: 2 },
    },
    mulligans: 0,
    colors: {},
  };
  first.mainDeck = [{ id: 92196, quantity: 4 }];
  second.mainDeck = first.mainDeck;
  first.cardWinrates[92196] = record;
  second.cardWinrates[92196] = {
    ...record,
    wins: 0,
    turnsUsed: [],
    turnsFirstUsed: [],
    initHandWins: 1,
    initHandsLosses: 0,
    initHandCastGames: 0,
    initHandGamesWithCastData: 1,
    handImpact: {
      withCard: { wins: 1, losses: 0 },
      withoutCard: { wins: 1, losses: 1 },
    },
  };
  const fullStats = aggregateStats([]);
  fullStats.decks.deck = ["first", "second"];
  fullStats.deckIndex = { first, second };
  const { container } = render(
    <CardsWinratesView
      dbDeck={second}
      fullStats={fullStats}
      setRegularView={jest.fn()}
    />
  );

  fireEvent.click(screen.getByRole("button", { name: /^v2/ }));
  fireEvent.click(screen.getByRole("button", { name: /^All versions/ }));
  const handRecord = screen.getByTitle(/4 wins \/ 5 games with this card/);
  expect(handRecord).toHaveTextContent("80% (5)");
  expect(within(handRecord).getByText("Cast 1/5")).toBeTruthy();
  expect(
    container.querySelector('.card-wr-line-wr[title="sample size: 1"]')
  ).toHaveTextContent("100% (1)");
  const impact = container.querySelector(
    ".card-wr-line-hand-impact.card-wr-hand-record"
  );
  expect(impact).toHaveTextContent("+40 pp");
  expect(impact).toHaveTextContent("Without 40% (5)");
});

it("keeps Deck Statistics open when fresh stats arrive for the same deck", async () => {
  const first = version("first", 1000, true);
  const second = version("second", 2000, false);
  const other = {
    ...version("other", 1000, true),
    id: "other",
    name: "Other deck",
  };
  const initial = aggregateStats([]);
  initial.decks = { deck: ["first"], other: ["other"] };
  initial.deckIndex = { first, other };
  store.dispatch(setFullStats(initial));

  const history = createMemoryHistory({ initialEntries: ["/decks/deck"] });
  render(
    <Provider store={store}>
      <Router history={history}>
        <Route path="/decks/:id">
          <DeckView openDeckView={jest.fn()} />
        </Route>
      </Router>
    </Provider>
  );

  fireEvent.click(screen.getByText("Deck Statistics"));
  expect(landRow(2)).toHaveTextContent("100% (2)");
  fireEvent.click(screen.getByRole("button", { name: /^v1/ }));
  fireEvent.click(screen.getByRole("button", { name: /^All versions/ }));

  // While match history is loading, the saved-deck fallback may temporarily
  // supply the deck without any game statistics.
  act(() => {
    store.dispatch(setFullStats(aggregateStats([])));
  });
  expect(screen.getByText("No opening hand data available.")).toBeTruthy();
  expect(screen.getByText("Normal View")).toBeTruthy();

  act(() => {
    store.dispatch(
      setFullStats({
        ...initial,
        decks: { ...initial.decks, deck: ["first", "second"] },
        deckIndex: { ...initial.deckIndex, second },
      })
    );
  });
  expect(screen.getByText("Card Winrates")).toBeTruthy();
  expect(screen.getByRole("button", { name: /^All versions/ })).toBeTruthy();
  expect(landRow(2)).toHaveTextContent("67% (3)");

  await act(async () => {
    history.push("/decks/other");
  });
  expect(screen.queryByText("Card Winrates")).toBeNull();
  expect(screen.queryByText("Normal View")).toBeNull();
  expect(screen.getByText("Other deck")).toBeTruthy();
  expect(screen.getByText("Deck Statistics")).toBeTruthy();
});
