import { InternalMatch } from "../types";
import { gameOnThePlay } from "../utils/matchResults";

interface ResultDetailsProps {
  match: InternalMatch;
}

export default function ResultDetails({
  match,
}: ResultDetailsProps): JSX.Element {
  const gameNumbers = Object.keys(match.gameStats).map(Number);
  const count = Math.max(3, ...gameNumbers.map((n) => n + 1));

  return (
    <div className="result-details">
      {Array.from({ length: count }, (_, i) => {
        const game = match.gameStats[i];
        const onThePlay = gameOnThePlay(match, i);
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
