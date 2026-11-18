import { ExploreDeckRow } from "../../data/fetchExploreDecks";
import aggregateMostUsedCards from "../exploreMostUsedCards";
import testSeedDatabase from "../testSeedDatabase";

testSeedDatabase();

function deck(games: number, wins: number, losses: number): ExploreDeckRow {
  return {
    games,
    wins,
    losses,
    deck: { mainDeck: [{ id: 92196, quantity: 4 }] },
  } as ExploreDeckRow;
}

it("keeps drawn matches in card usage totals but out of deck win rates", () => {
  const [card] = aggregateMostUsedCards([deck(3, 1, 1), deck(2, 0, 0)]);
  expect(card).toMatchObject({
    decks: 2,
    games: 5,
    wins: 1,
    losses: 1,
    deckWinrate: 50,
  });
});

it("handles cards only seen in decks with drawn matches", () => {
  const [card] = aggregateMostUsedCards([deck(1, 0, 0)]);
  expect(card).toMatchObject({ games: 1, wins: 0, losses: 0, deckWinrate: 0 });
});
