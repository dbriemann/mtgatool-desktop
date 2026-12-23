import { ReactNode } from "react";

import { FirstHandWinrate, StatsDeck } from "../../../types/dbTypes";
import {
  durationLabels,
  manaLabels,
  sumWinrates,
  winrateDifference,
} from "../../../utils/deckStatistics";
import getWinrateValue from "../../../utils/getWinrateValue";
import Colors from "../../../utils/mtga/colors";
import ManaCost from "../../ManaCost";
import Separator from "../../Separator";
import Section from "../../ui/Section";
import { WinrateCell } from "./FirstHandTable";

interface PlayDrawRow {
  key: string;
  label: ReactNode;
  record: FirstHandWinrate;
}

function sumPlayDraw(
  records: (FirstHandWinrate | undefined)[]
): FirstHandWinrate {
  return {
    overall: sumWinrates(records.map((record) => record?.overall)),
    onThePlay: sumWinrates(records.map((record) => record?.onThePlay)),
    onTheDraw: sumWinrates(records.map((record) => record?.onTheDraw)),
  };
}

function PlayDrawTable({
  title,
  label,
  rows,
}: {
  title: string;
  label: string;
  rows: PlayDrawRow[];
}): JSX.Element {
  return (
    <table className="first-hand-table" aria-label={title}>
      <thead>
        <tr>
          <th scope="col">{label}</th>
          <th scope="col">Overall</th>
          <th scope="col">Going 1st</th>
          <th scope="col">Going 2nd</th>
        </tr>
      </thead>
      <tbody>
        {rows.map((row) => (
          <tr key={row.key}>
            <th scope="row">{row.label}</th>
            <WinrateCell record={row.record.overall} />
            <WinrateCell record={row.record.onThePlay} />
            <WinrateCell record={row.record.onTheDraw} />
          </tr>
        ))}
      </tbody>
    </table>
  );
}

export function formatDifference(difference: number | undefined): string {
  if (difference === undefined) return "—";
  return `${difference > 0 ? "+" : ""}${difference} pp`;
}

function VersionComparison({
  decks,
  selected,
  versionLabels,
}: {
  decks: StatsDeck[];
  selected: string;
  versionLabels: Record<string, string>;
}): JSX.Element {
  return (
    <Section className="deck-stats-panel deck-stats-wide">
      <Separator>Deck Version Comparison</Separator>
      <table
        className="first-hand-table version-comparison-table"
        aria-label="Deck Version Comparison"
      >
        <thead>
          <tr>
            <th scope="col">Version</th>
            <th scope="col">Games W–L</th>
            <th scope="col">Game WR</th>
            <th scope="col">Change</th>
            <th scope="col">Match WR</th>
          </tr>
        </thead>
        <tbody>
          {decks.map((deck, index) => {
            const previous = decks[index + 1];
            const gameRecord = {
              wins: deck.stats.gameWins,
              losses: deck.stats.gameLosses,
            };
            const difference = previous
              ? winrateDifference(gameRecord, {
                  wins: previous.stats.gameWins,
                  losses: previous.stats.gameLosses,
                })
              : undefined;
            let differenceClass = "";
            if (difference && difference > 0) differenceClass = "green-bright";
            else if (difference && difference < 0)
              differenceClass = "red-bright";
            return (
              <tr
                key={deck.deckHash}
                className={selected === deck.deckHash ? "selected-version" : ""}
              >
                <th scope="row">{versionLabels[deck.deckHash]}</th>
                <td>
                  {gameRecord.wins}–{gameRecord.losses}
                </td>
                <WinrateCell record={gameRecord} />
                <td className={differenceClass}>
                  {formatDifference(difference)}
                </td>
                <WinrateCell
                  record={{
                    wins: deck.stats.matchWins,
                    losses: deck.stats.matchLosses,
                  }}
                />
              </tr>
            );
          })}
        </tbody>
      </table>
      <div className="settings-note first-hand-note">
        Game winrate change in percentage points compared with the preceding
        version.
      </div>
    </Section>
  );
}

function OpeningHandCurve({ decks }: { decks: StatsDeck[] }): JSX.Element {
  const keys = decks.flatMap((deck) =>
    Object.keys(deck.details?.openingCurve || {})
  );
  const highestCount = Math.max(
    7,
    ...keys.flatMap((key) => key.split(",").map(Number))
  );
  const counts = Array.from({ length: highestCount + 1 }, (_, index) => index);
  return (
    <Section className="deck-stats-panel deck-stats-wide">
      <Separator>Opening-Hand Mana Curve</Separator>
      <div className="settings-note first-hand-note">
        Winrate by land count and number of spells with mana value 2 or less in
        the last recorded opening hand.
      </div>
      <table
        className="first-hand-table opening-curve-table"
        aria-label="Opening-Hand Mana Curve"
      >
        <thead>
          <tr>
            <th scope="col">Lands</th>
            <th colSpan={counts.length} scope="colgroup">
              Cheap spells
            </th>
          </tr>
          <tr>
            <th scope="col" />
            {counts.map((count) => (
              <th scope="col" key={count}>
                {count}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {counts.map((lands) => (
            <tr key={lands}>
              <th scope="row">{lands}</th>
              {counts.map((spells) => (
                <WinrateCell
                  key={spells}
                  record={sumWinrates(
                    decks.map(
                      (deck) => deck.details?.openingCurve[`${lands},${spells}`]
                    )
                  )}
                />
              ))}
            </tr>
          ))}
        </tbody>
      </table>
    </Section>
  );
}

function ManaConsistency({ decks }: { decks: StatsDeck[] }): JSX.Element {
  return (
    <Section className="deck-stats-panel">
      <Separator>Mana Consistency</Separator>
      <table
        className="first-hand-table mana-consistency-table"
        aria-label="Mana Consistency"
      >
        <thead>
          <tr>
            <th scope="col">Scenario</th>
            <th scope="col">Frequency</th>
            <th scope="col">WR if occurred</th>
            <th scope="col">WR otherwise</th>
          </tr>
        </thead>
        <tbody>
          {Object.entries(manaLabels).map(([key, label]) => {
            const occurred = sumWinrates(
              decks.map((deck) => deck.details?.mana[key]?.occurred)
            );
            const otherwise = sumWinrates(
              decks.map((deck) => deck.details?.mana[key]?.otherwise)
            );
            const count = occurred.wins + occurred.losses;
            const total = count + otherwise.wins + otherwise.losses;
            return (
              <tr key={key}>
                <th scope="row">{label}</th>
                <td>
                  {total > 0
                    ? `${getWinrateValue(
                        count,
                        total - count
                      )}% (${count}/${total})`
                    : "—"}
                </td>
                <WinrateCell record={occurred} />
                <WinrateCell record={otherwise} />
              </tr>
            );
          })}
        </tbody>
      </table>
      <div className="settings-note first-hand-note">
        Completed player turns only, using recorded land plays. Land-heavy draws
        use the first five recorded draws after play begins. Only games with
        sufficient action-log data are included.
      </div>
    </Section>
  );
}

export default function DeckStatisticsTables({
  decks,
  allVersions,
  selected,
  versionLabels,
}: {
  decks: StatsDeck[];
  allVersions: StatsDeck[];
  selected: string;
  versionLabels: Record<string, string>;
}): JSX.Element {
  const matchupKeys = [
    ...new Set(
      decks.flatMap((deck) => Object.keys(deck.details?.matchups || {}))
    ),
  ];
  const matchupRows = matchupKeys
    .map((key) => {
      const colors = new Colors().addFromBits(Number(key));
      const name =
        key === "32" ? "Colorless" : colors.getColorArchetype() || "Unknown";
      return {
        key,
        label: (
          <span className="deck-stats-matchup">
            <ManaCost colors={colors.get()} /> {name}
          </span>
        ),
        record: sumPlayDraw(
          decks.map((deck) => deck.details?.matchups[Number(key)])
        ),
      };
    })
    .sort(
      (a, b) =>
        b.record.overall.wins +
        b.record.overall.losses -
        a.record.overall.wins -
        a.record.overall.losses
    );

  return (
    <div className="deck-statistics-panels">
      <Section className="deck-stats-panel">
        <Separator>Mulligan Winrates</Separator>
        <PlayDrawTable
          title="Mulligan Winrates"
          label="Mulligans"
          rows={[0, 1, 2].map((count) => ({
            key: String(count),
            label: count === 2 ? "2+" : count,
            record: sumPlayDraw(
              decks.map((deck) => deck.details?.mulligans[count])
            ),
          }))}
        />
        <div className="settings-note first-hand-note">
          Number of recorded redraws, including free mulligans.
        </div>
      </Section>
      <Section className="deck-stats-panel">
        <Separator>Game Duration</Separator>
        <PlayDrawTable
          title="Game Duration"
          label="Duration"
          rows={Object.entries(durationLabels).map(([key, label]) => ({
            key,
            label,
            record: sumPlayDraw(
              decks.map((deck) => deck.details?.duration[key])
            ),
          }))}
        />
      </Section>
      <Section className="deck-stats-panel">
        <Separator>Matchups</Separator>
        <PlayDrawTable
          title="Matchups"
          label="Opponent colors"
          rows={matchupRows}
        />
        {matchupRows.length === 0 && (
          <div className="settings-note first-hand-note">
            No recorded matchups.
          </div>
        )}
      </Section>
      <ManaConsistency decks={decks} />
      <OpeningHandCurve decks={decks} />
      <VersionComparison
        decks={allVersions}
        selected={selected}
        versionLabels={versionLabels}
      />
    </div>
  );
}
