import { fireEvent, render, screen, within } from "@testing-library/react";

import { DbSeasons } from "../../../../types/dbTypes";
import setLocalSetting from "../../../../utils/setLocalSetting";
import { MatchData } from "../../history/convertDbMatchData";
import ViewTimeline from "../ViewTimeline";

let mockSeasons: DbSeasons;
jest.mock("react-redux", () => ({
  useSelector: (select: any) => select({ mainData: { seasons: mockSeasons } }),
}));
jest.mock("../../../../hooks/useCardImage", () => ({
  useCardArtCrop: () => "",
}));

function match(
  playerWins: number,
  playerLosses: number,
  timestamp: number,
  deckName = "Test deck"
): MatchData {
  return {
    playerWins,
    playerLosses,
    timestamp,
    win: playerWins > playerLosses,
    eventId: "Play",
    internalMatch: {
      playerDeck: { name: deckName },
      player: { rank: "Unranked" },
    },
  } as MatchData;
}

it("shows draws in timeline totals, deck legend and deck panel without adding a loss", () => {
  render(
    <ViewTimeline
      matchesData={[match(1, 0, 1), match(0, 1, 2), match(0, 0, 3)]}
    />
  );
  expect(screen.getByText("50.0%")).toBeTruthy();
  expect(screen.getAllByText("1-1-1 (W-L-D)")).toHaveLength(3);
  expect(screen.getByText("1-1-1 (W-L-D) (50%)")).toBeTruthy();
  expect(screen.queryByText("Loss streak")).toBeNull();
});

it("handles a draw-only timeline", () => {
  const { container } = render(<ViewTimeline matchesData={[match(0, 0, 1)]} />);
  expect(screen.getAllByText("0-0-1 (W-L-D)")).toHaveLength(2);
  expect(container.textContent).not.toMatch(/NaN|Infinity/);
  expect(screen.queryByText("Loss streak")).toBeNull();
});

beforeEach(() => {
  mockSeasons = {};
  setLocalSetting("timelineRange", "{}");
});

it("restores the date preset and drag zoom together and clears both with Show all", () => {
  const day = 86400000;
  const now = Date.now();
  const matchesData = [20, 10, 5, 1].map((days) =>
    match(1, 0, now - days * day)
  );
  const view = render(<ViewTimeline matchesData={matchesData} />);
  const count = () =>
    within(screen.getByText("Matches").parentElement as HTMLElement);
  expect(count().getByText("4")).toBeTruthy();

  fireEvent.click(screen.getByRole("button", { name: "All time" }));
  fireEvent.click(screen.getByRole("button", { name: "Last 2 weeks" }));
  expect(count().getByText("3")).toBeTruthy();

  const plot = view.container.querySelector("svg[viewBox='0 0 100 100']")
    ?.parentElement as HTMLElement;
  jest.spyOn(plot, "getBoundingClientRect").mockReturnValue({
    left: 0,
    width: 100,
  } as DOMRect);
  plot.setPointerCapture = jest.fn();
  const pointer = (type: string, clientX: number) => {
    const event = new MouseEvent(type, { bubbles: true, clientX });
    Object.assign(event, { isPrimary: true, pointerId: 1 });
    fireEvent(plot, event);
  };

  pointer("pointerdown", 50);
  pointer("pointermove", 0);
  pointer("pointerup", 0);
  expect(count().getByText("2")).toBeTruthy();

  view.unmount();
  const restored = render(<ViewTimeline matchesData={matchesData} />);
  expect(screen.getByRole("button", { name: "Last 2 weeks" })).toBeTruthy();
  expect(count().getByText("2")).toBeTruthy();

  fireEvent.click(screen.getByRole("button", { name: "Show all" }));
  expect(count().getByText("4")).toBeTruthy();
  restored.unmount();
  render(<ViewTimeline matchesData={matchesData} />);
  expect(screen.getByRole("button", { name: "All time" })).toBeTruthy();
  expect(count().getByText("4")).toBeTruthy();
});

it("uses the reported boundaries for Current season and handles missing dates", () => {
  const now = Date.now();
  const matchesData = [match(0, 1, now - 10000), match(1, 0, now - 1000)];
  const view = render(<ViewTimeline matchesData={matchesData} />);
  fireEvent.click(screen.getByRole("button", { name: "All time" }));
  fireEvent.click(screen.getByRole("button", { name: "Current season" }));
  expect(screen.getByText(/Current season dates are unavailable/)).toBeTruthy();

  mockSeasons = { 1: { ordinal: 1, start: now - 5000, end: now + 86400000 } };
  view.rerender(<ViewTimeline matchesData={matchesData} />);
  expect(screen.getByText("100.0%")).toBeTruthy();
});

it("filters Constructed by queue and keeps Limited independent", () => {
  render(
    <ViewTimeline
      matchesData={[
        { ...match(1, 0, 1), eventId: "Traditional_Timeless_Ladder" },
        match(0, 1, 2),
        { ...match(1, 0, 3), eventId: "Constructed_Event_v2" },
        { ...match(0, 1, 4), eventId: "PremierDraft_EOE_20250801" },
      ]}
    />
  );
  expect(screen.getByText("66.7%")).toBeTruthy();

  fireEvent.click(screen.getByText("Ranked"));
  expect(screen.getByText("100.0%")).toBeTruthy();
  expect(screen.getByText("Rank progression")).toBeTruthy();

  fireEvent.click(screen.getByText("Play"));
  expect(screen.queryByText("Rank progression")).toBeNull();
  expect(screen.getByText("Win rate over time")).toBeTruthy();
  expect(screen.getByText("0.0%")).toBeTruthy();

  fireEvent.click(screen.getByRole("button", { name: "Show all" }));
  expect(screen.getByText("66.7%")).toBeTruthy();
  expect(screen.getByText("Rank progression")).toBeTruthy();
  fireEvent.click(screen.getByText("Play"));

  fireEvent.click(screen.getByText("Limited"));
  expect(screen.getByText("Rank progression")).toBeTruthy();
  expect(screen.queryByText("Ranked")).toBeNull();
  expect(screen.getByText("0.0%")).toBeTruthy();
});

it("restores the renamed Last 24h preset from older settings", () => {
  setLocalSetting("timelineRange", JSON.stringify({ dateRange: "Last day" }));
  const now = Date.now();
  render(
    <ViewTimeline
      matchesData={[
        match(0, 1, now - 25 * 60 * 60 * 1000),
        match(1, 0, now - 23 * 60 * 60 * 1000),
      ]}
    />
  );
  expect(screen.getByRole("button", { name: "Last 24h" })).toBeTruthy();
  expect(screen.getByText("100.0%")).toBeTruthy();
});

it("remembers the queue across remounts and persists Show all", () => {
  const now = Date.now();
  const matchesData = [
    { ...match(1, 0, now - 1000), eventId: "Ladder" },
    match(0, 1, now - 500),
  ];
  const renderTimeline = () =>
    render(<ViewTimeline matchesData={matchesData} />);
  let view = renderTimeline();

  fireEvent.click(screen.getByText("Ranked"));
  fireEvent.click(screen.getByRole("button", { name: "All time" }));
  fireEvent.click(screen.getByRole("button", { name: "Last 24h" }));
  view.unmount();
  view = renderTimeline();
  expect(screen.getByRole("button", { name: "Last 24h" })).toBeTruthy();
  expect(screen.getByText("100.0%")).toBeTruthy();

  fireEvent.click(screen.getByText("Play"));
  view.unmount();
  view = renderTimeline();
  expect(screen.getByText("0.0%")).toBeTruthy();
  expect(screen.queryByText("Rank progression")).toBeNull();

  fireEvent.click(screen.getByRole("button", { name: "Show all" }));
  view.unmount();
  renderTimeline();
  expect(screen.getByRole("button", { name: "All time" })).toBeTruthy();
  expect(screen.getByText("50.0%")).toBeTruthy();
});

it("shows the highest win rate above the most-played deck", () => {
  render(
    <ViewTimeline
      matchesData={[
        match(0, 0, 1, "Draw only"),
        match(1, 0, 2, "Higher win rate"),
        match(0, 0, 3, "Higher win rate"),
        match(1, 0, 4, "More matches"),
        match(0, 1, 5, "More matches"),
        match(0, 0, 6, "More matches"),
      ]}
    />
  );
  const panel = (heading: string) =>
    within(screen.getByText(heading).parentElement as HTMLElement);
  expect(panel("Top deck").getByText("Higher win rate")).toBeTruthy();
  expect(panel("Most played").getByText("More matches")).toBeTruthy();
});
