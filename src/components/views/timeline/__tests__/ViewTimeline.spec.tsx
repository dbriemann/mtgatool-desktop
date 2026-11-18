import { render, screen } from "@testing-library/react";

import { MatchData } from "../../history/convertDbMatchData";
import ViewTimeline from "../ViewTimeline";

jest.mock("react-redux", () => ({
  useSelector: (select: any) => select({ mainData: { seasons: {} } }),
}));
jest.mock("../../../../hooks/useCardImage", () => ({
  useCardArtCrop: () => "",
}));

function match(
  playerWins: number,
  playerLosses: number,
  timestamp: number
): MatchData {
  return {
    playerWins,
    playerLosses,
    timestamp,
    win: playerWins > playerLosses,
    eventId: "Play",
    internalMatch: {
      playerDeck: { name: "Test deck" },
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
  expect(screen.getAllByText("1-1-1 (W-L-D)")).toHaveLength(2);
  expect(screen.getByText("1-1-1 (W-L-D) (50%)")).toBeTruthy();
  expect(screen.queryByText("Loss streak")).toBeNull();
});

it("handles a draw-only timeline", () => {
  const { container } = render(<ViewTimeline matchesData={[match(0, 0, 1)]} />);
  expect(screen.getAllByText("0-0-1 (W-L-D)")).toHaveLength(2);
  expect(container.textContent).not.toMatch(/NaN|Infinity/);
  expect(screen.queryByText("Loss streak")).toBeNull();
});
