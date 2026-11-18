import { InternalMatch } from "../types";

interface ResultDetailsProps {
  match: InternalMatch;
}

export default function ResultDetails({
  match,
}: ResultDetailsProps): JSX.Element {
  const gameNumbers = Object.keys(match.gameStats).map(Number);
  const count = Math.max(3, ...gameNumbers.map((n) => n + 1));
  const hasPlayDrawData = match.toolVersion >= 262400;

  return (
    <div className="result-details">
      {Array.from({ length: count }, (_, i) => {
        const game = match.gameStats[i];
        const previous = match.gameStats[i - 1];
        let onThePlay: boolean | undefined;
        if (game) {
          if (hasPlayDrawData) {
            if (game.onThePlay > 0)
              onThePlay = game.onThePlay === match.player.seat;
          } else if (i === 0) {
            if (match.onThePlay > 0)
              onThePlay = match.onThePlay === match.player.seat;
          } else if (previous && previous.winner > 0) {
            onThePlay = previous.winner !== match.player.seat;
          }
        }
        const drawn = game && !game.winner;
        const won = game && game.winner === match.player.seat;
        let outcome = "Loss";
        let gameClass = "onthedraw";
        if (!game) gameClass = "notplayed";
        else if (drawn) {
          outcome = "Draw";
          gameClass = "drawn-game";
        } else if (won) {
          outcome = "Win";
          gameClass = "ontheplay";
        }
        let playLabel = "";
        let playText = "-";
        let playClass = "notplayedtext";
        if (onThePlay !== undefined) {
          playLabel = onThePlay ? "On the Play, " : "On the Draw, ";
          playText = onThePlay ? "P" : "D";
          playClass = onThePlay ? "ontheplaytext" : "onthedrawtext";
        }
        const title = game ? playLabel + outcome : "Not played";
        return (
          <div
            key={i}
            title={title}
            style={{ display: "flex", flexDirection: "column" }}
          >
            <div className={playClass}>{playText}</div>
            <div className={gameClass}>{drawn ? "=" : null}</div>
          </div>
        );
      })}
    </div>
  );
}
