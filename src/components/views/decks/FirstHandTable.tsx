import { StatsDeck, Winrate } from "../../../types/dbTypes";
import { emptyFirstHandWinrate } from "../../../utils/firstHandWinrates";
import getWinrateClass from "../../../utils/getWinrateClass";
import getWinrateValue from "../../../utils/getWinrateValue";

const columns = [
  { key: "overall", label: "Overall" },
  { key: "onThePlay", label: "Going 1st" },
  { key: "onTheDraw", label: "Going 2nd" },
] as const;

export function WinrateCell({ record }: { record: Winrate }): JSX.Element {
  const { wins, losses } = record;
  const games = wins + losses;
  const rate = getWinrateValue(wins, losses);
  return (
    <td title={`${wins} wins / ${games} games`}>
      <span className={games ? getWinrateClass(rate / 100) : ""}>
        {games ? `${rate}%` : "—"}
      </span>
      {games > 0 && <span className="first-hand-samples"> ({games})</span>}
    </td>
  );
}

export default function FirstHandTable({
  decks,
}: {
  decks: StatsDeck[];
}): JSX.Element {
  const rows = Array.from({ length: 8 }, emptyFirstHandWinrate);
  const total = emptyFirstHandWinrate();

  decks.forEach((deck) => {
    Object.entries(deck.firstHandWinrates || {}).forEach(
      ([landCount, source]) => {
        const lands = Number(landCount);
        if (!rows[lands]) rows[lands] = emptyFirstHandWinrate();
        columns.forEach(({ key }) => {
          rows[lands][key].wins += source[key].wins;
          rows[lands][key].losses += source[key].losses;
          total[key].wins += source[key].wins;
          total[key].losses += source[key].losses;
        });
      }
    );
  });

  return (
    <>
      <div className="settings-note first-hand-note">
        Land counts in the last recorded opening hand, before putting cards on
        the bottom after mulligans. Game counts are shown in parentheses. Games
        with unknown play order count toward Overall.
      </div>
      <table className="first-hand-table" aria-label="First Hand">
        <thead>
          <tr>
            <th scope="col">Lands</th>
            {columns.map(({ key, label }) => (
              <th key={key} scope="col">
                {label}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {rows.map((row, lands) => (
            // The row's identity is its land count, which is also its index.
            // eslint-disable-next-line react/no-array-index-key
            <tr key={lands}>
              <th scope="row">{lands}</th>
              {columns.map(({ key }) => (
                <WinrateCell key={key} record={row[key]} />
              ))}
            </tr>
          ))}
        </tbody>
        <tfoot>
          <tr>
            <th scope="row">All hands</th>
            {columns.map(({ key }) => (
              <WinrateCell key={key} record={total[key]} />
            ))}
          </tr>
        </tfoot>
      </table>
      {total.overall.wins + total.overall.losses === 0 && (
        <div className="settings-note first-hand-note">
          No opening hand data available.
        </div>
      )}
    </>
  );
}
