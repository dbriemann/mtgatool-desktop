import getPlayerBySeat from "./getPlayerBySeat";
import { ActionLogLineProps } from "./types";

export default function LineWin(props: ActionLogLineProps) {
  const { line, players } = props;

  // Older versions stored a draw as a WIN with seat 0.
  if (line.type === "GAME_DRAW" || (line.type === "WIN" && !line.seat)) {
    return <div className="log-line draw-result">Game drawn.</div>;
  }
  if (line.type !== "WIN") return <></>;

  const playerName = getPlayerBySeat(line.seat || 0, players);

  return (
    <>
      <div className={`log-line seat-${line.seat} winner`}>
        {playerName}&nbsp;won!
      </div>
    </>
  );
}
