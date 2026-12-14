import assignDeckHues from "../assignDeckHues";

it("separates neighbors on both charts, including matching and nearby hues", () => {
  const matchDecks = ["Aa", "Ab", "BB", "BC", "Aa"];
  const rankedDecks = ["Aa", "BB", "Aa"];
  const hues = assignDeckHues(matchDecks, rankedDecks);

  expect(hues.size).toBe(4);
  // Aa and BB hash to the same hue and meet only on the rank chart.
  [matchDecks, rankedDecks].forEach((decks) => {
    decks.slice(1).forEach((deck, i) => {
      const first = hues.get(decks[i]) as number;
      const second = hues.get(deck) as number;
      const distance = Math.abs(first - second);
      expect(Math.min(distance, 360 - distance)).toBeGreaterThanOrEqual(36);
    });
  });
});

it("does not reuse hues for decks that are never adjacent", () => {
  // Aa and BB hash to the same hue, while Ab starts one degree away.
  const decks = ["Aa", "Separator", "BB", "Separator", "Ab"];
  const hues = assignDeckHues(decks);
  expect(hues.size).toBe(4);
  expect(new Set(hues.values()).size).toBe(4);
});

it("keeps all hues unique when many decks appear", () => {
  const decks = Array.from({ length: 60 }, (_, i) => `Deck ${i + 1}`);
  const hues = assignDeckHues(decks);
  expect(new Set(hues.values()).size).toBe(decks.length);
});
