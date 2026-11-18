import { render, screen } from "@testing-library/react";

import { InternalMatch } from "../../types";
import LineWin from "../action-log-v2/LineWon";
import ResultDetails from "../ResultDetails";

it("shows a draw neutrally and includes the extra game in best-of-three", () => {
  const match = {
    toolVersion: 262400,
    player: { seat: 1 },
    gameStats: [
      { winner: 0, onThePlay: 1 },
      { winner: 1, onThePlay: 1 },
      { winner: 2, onThePlay: 2 },
      { winner: 1, onThePlay: 1 },
    ],
  } as unknown as InternalMatch;
  const { container } = render(<ResultDetails match={match} />);
  expect(screen.getByTitle("On the Play, Draw")).toBeTruthy();
  expect(container.querySelectorAll(".drawn-game")).toHaveLength(1);
  expect(screen.getAllByTitle("On the Play, Win")).toHaveLength(2);
  expect(screen.getByTitle("On the Draw, Loss")).toBeTruthy();
});

it("does not infer on-the-play from a previous drawn game in old recordings", () => {
  const match = {
    toolVersion: 1,
    player: { seat: 1 },
    onThePlay: 1,
    gameStats: [{ winner: 0 }, { winner: 1 }],
  } as unknown as InternalMatch;
  render(<ResultDetails match={match} />);
  expect(screen.getByTitle("Win")).toBeTruthy();
});

it.each(["WIN", "GAME_DRAW"] as const)(
  "renders %s with seat 0 as a draw",
  (type) => {
    render(
      <LineWin
        line={{ type, seat: 0, timestamp: 0 }}
        players={[]}
        timeStart={0}
      />
    );
    expect(screen.getByText("Game drawn.")).toBeTruthy();
  }
);
