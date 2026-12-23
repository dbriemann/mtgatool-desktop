/* eslint-disable react/jsx-props-no-spreading */
/* eslint-disable no-nested-ternary */
/* eslint-disable radix */

import { useMemo, useState } from "react";
import { useSortBy, useTable } from "react-table";

import { CardObject, DbCardDataV2 } from "../../../types";
import { CardWinrateData, StatsDeck } from "../../../types/dbTypes";
import { AggregatedStats } from "../../../utils/aggregateStats";
import compareCards from "../../../utils/compareCards";
import { sumWinrates, winrateDifference } from "../../../utils/deckStatistics";
import getLocalSetting from "../../../utils/getLocalSetting";
import getWinrateClass from "../../../utils/getWinrateClass";
import getWinrateValue from "../../../utils/getWinrateValue";
import database from "../../../utils/mtga/database";
import Deck from "../../../utils/mtga/deck";
import setLocalSetting from "../../../utils/setLocalSetting";
import CardTile from "../../CardTile";
import Separator from "../../Separator";
import Button from "../../ui/Button";
import Section from "../../ui/Section";
import Select from "../../ui/Select";
import DeckStatisticsTables, { formatDifference } from "./DeckStatisticsTables";
import FirstHandTable from "./FirstHandTable";

function sortByLastUsed(a: StatsDeck, b: StatsDeck) {
  if (a.lastUsed > b.lastUsed) return -1;
  if (a.lastUsed < b.lastUsed) return 1;
  return 0;
}

interface LineData {
  wr: CardWinrateData;
  cardObj: DbCardDataV2;
  quantity: number;
  name: string;
  winrate: number;
  initHandWinrate: number;
  handImpact: number | undefined;
  sidedIn: number;
  sidedOut: number;
  sideInWinrate: number;
  sideOutWinrate: number;
  avgTurn: number;
  avgFirstTurn: number;
  mulligans: number;
}

function cardWinrateLineData(
  winrates: Record<number, CardWinrateData>,
  cardObj: DbCardDataV2,
  quantity: number,
  name: string
): LineData {
  const wr = winrates[cardObj.GrpId];
  const winrate = getWinrateValue(wr.wins, wr.losses);
  const sideInWinrate = getWinrateValue(wr.sideInWins, wr.sideInLosses);
  const initHandWinrate = getWinrateValue(wr.initHandWins, wr.initHandsLosses);
  const sideOutWinrate = getWinrateValue(wr.sideOutWins, wr.sideOutLosses);

  const sum = wr.turnsUsed.reduce((a, b) => a + b, 0);
  const avgTurn = sum / wr.turnsUsed.length || 0;

  const firstSum = wr.turnsFirstUsed.reduce((a, b) => a + b, 0);
  const avgFirstTurn = firstSum / wr.turnsFirstUsed.length || 0;

  return {
    wr,
    cardObj,
    quantity,
    name,
    winrate,
    initHandWinrate,
    handImpact: wr.handImpact
      ? winrateDifference(wr.handImpact.withCard, wr.handImpact.withoutCard)
      : undefined,
    sidedIn: wr.sidedIn,
    sidedOut: wr.sidedOut,
    sideInWinrate,
    sideOutWinrate,
    avgTurn,
    avgFirstTurn,
    mulligans: wr.mulligans,
  };
}

function cardWinrateLine(line: LineData): JSX.Element {
  const {
    wr,
    cardObj,
    quantity,
    name,
    winrate,
    initHandWinrate,
    handImpact,
    sidedIn,
    sidedOut,
    sideInWinrate,
    sideOutWinrate,
    avgTurn,
    avgFirstTurn,
    mulligans,
  } = line;

  const castGames = wr.wins + wr.losses;
  const handGames = wr.initHandWins + wr.initHandsLosses;
  const withRecord = wr.handImpact?.withCard;
  const withoutRecord = wr.handImpact?.withoutCard;
  const withGames = withRecord ? withRecord.wins + withRecord.losses : 0;
  const withoutGames = withoutRecord
    ? withoutRecord.wins + withoutRecord.losses
    : 0;
  const impactTitle = `With card in opening hand: ${
    withRecord?.wins || 0
  } wins / ${withGames} games. Without card: ${
    withoutRecord?.wins || 0
  } wins / ${withoutGames} games. Based on games with the card in the deck and a recorded opening hand.`;
  const castDataGames = wr.initHandGamesWithCastData;
  // Lands are played, and the recorded cast list only contains spells.
  const showHandCast =
    handGames > 0 && !cardObj.Types.toLowerCase().includes("land");
  const handCastRecord =
    castDataGames > 0 ? `${wr.initHandCastGames}/${castDataGames}` : "—";
  const handCastTitle =
    castDataGames > 0
      ? ` Cast in ${handCastRecord} of those games with recorded cast data.`
      : " Cast records unavailable for these games.";

  return (
    <div className="card-wr-line" key={`${cardObj.GrpId}-${name}`}>
      <div className="card-wr-line-card">
        <CardTile
          indent="c"
          isHighlighted={false}
          isSideboard={false}
          showWildcards={false}
          card={cardObj}
          key={`main-${name}-${cardObj.GrpId}`}
          quantity={{ type: "NUMBER", quantity }}
        />
      </div>
      <div
        title={`sample size: ${castGames}`}
        className={`${getWinrateClass(
          winrate / 100,
          true
        )} ${"card-wr-item"} ${"card-wr-line-wr"}`}
      >
        <span>
          {winrate >= 0 ? `${winrate}%` : "-"}
          {castGames > 0 && (
            <span className="card-wr-detail"> ({castGames})</span>
          )}
        </span>
      </div>
      <div
        title={`${
          wr.initHandWins
        } wins / ${handGames} games with this card in the last recorded opening hand.${
          showHandCast ? handCastTitle : ""
        }`}
        className={`${getWinrateClass(
          initHandWinrate / 100,
          true
        )} card-wr-item card-wr-line-hand-wr card-wr-hand-record`}
      >
        <div>
          {initHandWinrate >= 0 ? `${initHandWinrate}%` : "-"}
          {handGames > 0 && (
            <span className="card-wr-detail"> ({handGames})</span>
          )}
        </div>
        {showHandCast && (
          <div className="card-wr-detail">Cast {handCastRecord}</div>
        )}
      </div>
      <div
        title={impactTitle}
        className="card-wr-item card-wr-line-hand-impact card-wr-hand-record"
      >
        <div
          className={
            handImpact !== undefined && handImpact > 0
              ? "green-bright"
              : handImpact !== undefined && handImpact < 0
              ? "red-bright"
              : ""
          }
        >
          {formatDifference(handImpact)}
        </div>
        {withoutRecord && withoutGames > 0 && (
          <div className="card-wr-detail">
            Without {getWinrateValue(withoutRecord.wins, withoutRecord.losses)}%
            ({withoutGames})
          </div>
        )}
      </div>
      <div className="card-wr-item card-wr-line-mulls">{mulligans}</div>
      <div className="card-wr-item card-wr-line-sided-in">{sidedIn}</div>
      <div className="card-wr-item card-wr-line-sided-out">{sidedOut}</div>
      <div
        title={`sample size: ${wr.sideInWins + wr.sideInLosses}`}
        className={`${getWinrateClass(
          sideInWinrate / 100,
          true
        )} ${"card-wr-item"} ${"card-wr-line-sided-in-wr"}`}
      >
        {sideInWinrate >= 0 ? `${sideInWinrate}%` : "-"}
      </div>
      <div
        title={`sample size: ${wr.sideOutWins + wr.sideOutLosses}`}
        className={`${getWinrateClass(
          sideOutWinrate / 100,
          true
        )} ${"card-wr-item"} ${"card-wr-line-sided-out-wr"}`}
      >
        {sideOutWinrate >= 0 ? `${sideOutWinrate}%` : "-"}
      </div>
      <div
        title={`sample size: ${wr.turnsUsed.length}`}
        className={`card-wr-item card-wr-line-avg-turn"}`}
      >
        {avgTurn.toFixed(2)}
      </div>
      <div
        title={`sample size: ${wr.turnsFirstUsed.length}`}
        className={`${"card-wr-item"} ${"card-wr-line-avg-first"}`}
      >
        {avgFirstTurn.toFixed(2)}
      </div>
    </div>
  );
}

const ALL_VERSIONS = "all";

function readSelectedVersions(): Record<string, string> {
  try {
    return JSON.parse(getLocalSetting("deckStatisticsVersions")) || {};
  } catch (e) {
    return {};
  }
}

interface CardsWinratesViewProps {
  dbDeck: StatsDeck;
  fullStats: AggregatedStats;
  setRegularView: () => void;
}

export default function CardsWinratesView(
  props: CardsWinratesViewProps
): JSX.Element {
  const { dbDeck, fullStats, setRegularView } = props;

  const allVStats: StatsDeck = {
    id: "",
    deckTileId: 0,
    name: "",
    mainDeck: [],
    sideboard: [],
    commanders: [],
    companions: [],
    playerId: "",
    deckHash: "",
    matches: {},
    colors: 0,
    lastUsed: 0,
    stats: {
      gameWins: 0,
      gameLosses: 0,
      matchWins: 0,
      matchLosses: 0,
    },
    totalGames: 0,
    cardWinrates: {},
    winrate: 0,
  };

  const decks = fullStats.decks[dbDeck.id] || [];

  const allDecksStats = decks
    .map((d) => fullStats.deckIndex[d])
    .sort(sortByLastUsed);

  const [selectedVersions, setSelectedVersions] =
    useState(readSelectedVersions);
  const deckKey = JSON.stringify([dbDeck.playerId, dbDeck.id]);
  const savedVersion = selectedVersions[deckKey];
  const selectedDeck = allDecksStats.find((v) => v.deckHash === savedVersion);
  const currentDeckVersion =
    savedVersion === ALL_VERSIONS
      ? ALL_VERSIONS
      : (selectedDeck || allDecksStats[0])?.deckHash || ALL_VERSIONS;

  let allGames = 0;
  const deckHashesToName: Record<string, string> = {};
  allDecksStats.forEach((v, index) => {
    const lastUsed = new Date(v.lastUsed);
    allGames += v.totalGames;

    allVStats.id = v.id;
    allVStats.deckTileId = v.deckTileId;
    allVStats.name = v.name;
    v.mainDeck.forEach((c: CardObject) => {
      let found = false;
      allVStats.mainDeck.forEach((cc: CardObject) => {
        if (cc.id === c.id) found = true;
      });

      if (!found) allVStats.mainDeck.push(c);
    });

    v.sideboard.forEach((c: CardObject) => {
      let found = false;
      allVStats.sideboard.forEach((cc: CardObject) => {
        if (cc.id === c.id) found = true;
      });

      if (!found) allVStats.sideboard.push(c);
    });

    Object.keys(v.cardWinrates).forEach((cid: any) => {
      if (!allVStats.cardWinrates[cid]) {
        allVStats.cardWinrates[cid] = { ...v.cardWinrates[cid] };
      } else {
        allVStats.cardWinrates[cid].initHandWins +=
          v.cardWinrates[cid].initHandWins;
        allVStats.cardWinrates[cid].initHandsLosses +=
          v.cardWinrates[cid].initHandsLosses;
        allVStats.cardWinrates[cid].initHandCastGames +=
          v.cardWinrates[cid].initHandCastGames;
        allVStats.cardWinrates[cid].initHandGamesWithCastData +=
          v.cardWinrates[cid].initHandGamesWithCastData;
        const existingImpact = allVStats.cardWinrates[cid].handImpact;
        const incomingImpact = v.cardWinrates[cid].handImpact;
        if (existingImpact || incomingImpact) {
          allVStats.cardWinrates[cid].handImpact = {
            withCard: sumWinrates([
              existingImpact?.withCard,
              incomingImpact?.withCard,
            ]),
            withoutCard: sumWinrates([
              existingImpact?.withoutCard,
              incomingImpact?.withoutCard,
            ]),
          };
        }
        allVStats.cardWinrates[cid].losses += v.cardWinrates[cid].losses;
        allVStats.cardWinrates[cid].wins += v.cardWinrates[cid].wins;
        allVStats.cardWinrates[cid].mulligans += v.cardWinrates[cid].mulligans;
        allVStats.cardWinrates[cid].sideInLosses +=
          v.cardWinrates[cid].sideInLosses;
        allVStats.cardWinrates[cid].sideInWins +=
          v.cardWinrates[cid].sideInWins;
        allVStats.cardWinrates[cid].sideOutLosses +=
          v.cardWinrates[cid].sideOutLosses;
        allVStats.cardWinrates[cid].sideOutWins +=
          v.cardWinrates[cid].sideOutWins;
        allVStats.cardWinrates[cid].sidedIn += v.cardWinrates[cid].sidedIn;
        allVStats.cardWinrates[cid].sidedOut += v.cardWinrates[cid].sidedOut;
        allVStats.cardWinrates[cid].turnsFirstUsed = [
          ...v.cardWinrates[cid].turnsFirstUsed,
          ...allVStats.cardWinrates[cid].turnsFirstUsed,
        ];
        allVStats.cardWinrates[cid].turnsUsed = [
          ...v.cardWinrates[cid].turnsUsed,
          ...allVStats.cardWinrates[cid].turnsUsed,
        ];
      }
    });

    deckHashesToName[v.deckHash] = `v${
      allDecksStats.length - index
    } - ${lastUsed.toDateString()} - ${v.totalGames} games`;
  });

  deckHashesToName[ALL_VERSIONS] = `All versions - ${allGames} games`;

  const activeDeck =
    currentDeckVersion === ALL_VERSIONS
      ? allVStats
      : fullStats.deckIndex[currentDeckVersion];
  const selectedDecks =
    currentDeckVersion === ALL_VERSIONS ? allDecksStats : [activeDeck];
  const deck = new Deck(
    {},
    activeDeck.mainDeck || [],
    activeDeck.sideboard || []
  );

  const data = useMemo(() => {
    const winrates = activeDeck.cardWinrates;

    if (!winrates) return [];
    return Object.keys(winrates).map((grpid) => {
      const cardObj = database.card(parseInt(grpid));
      return cardObj
        ? cardWinrateLineData(winrates, cardObj, 1, cardObj.Name)
        : {
            cardObj: null,
          };
    });
  }, [fullStats, dbDeck.id, currentDeckVersion]);

  deck.sortMainboard(compareCards);
  deck.sortSideboard(compareCards);

  const columns = useMemo(
    () => [
      {
        Header: "Mainboard",
        accessor: "name",
        class: "card-wr-line-card",
      },
      {
        Header: "Cast WR",
        accessor: "winrate",
        class: "card-wr-line-wr",
      },
      {
        Header: "First Hand WR",
        accessor: "initHandWinrate",
        class: "card-wr-line-hand-wr",
      },
      {
        Header: "Hand Impact",
        accessor: "handImpact",
        class: "card-wr-line-hand-impact",
      },
      {
        Header: "Mulliganed",
        accessor: "mulligans",
        class: "card-wr-line-mulls",
      },
      {
        Header: "Sided In",
        accessor: "sidedIn",
        class: "card-wr-line-sided-in",
      },
      {
        Header: "Sided Out",
        accessor: "sidedOut",
        class: "card-wr-line-sided-out",
      },
      {
        Header: "Sided In WR",
        accessor: "sideInWinrate",
        class: "card-wr-line-sided-in-wr",
      },
      {
        Header: "Sided Out WR",
        accessor: "sideOutWinrate",
        class: "card-wr-line-sided-out-wr",
      },
      {
        Header: "Avg. turn",
        accessor: "avgTurn",
        class: "card-wr-line-avg-turn",
      },
      {
        Header: "Avg. First Turn",
        accessor: "avgFirstTurn",
        class: "card-wr-line-avg-first",
      },
    ],
    []
  ) as any;

  const { headerGroups, rows, prepareRow } = useTable(
    {
      columns,
      data,
    },
    useSortBy
  );

  return (
    <div className="cards-wr-view-grid">
      <Section
        style={{
          padding: "16px",
          gridArea: "controls",
          justifyContent: "center",
        }}
      >
        <Button text="Normal View" onClick={setRegularView} />
      </Section>
      <Section
        style={{
          gridArea: "desc",
          flexDirection: "column",
          justifyContent: "center",
        }}
      >
        <Separator>Deck Statistics</Separator>
        <Select
          style={{ margin: "8px auto", width: "300px" }}
          options={[...allDecksStats.map((v) => v.deckHash), ALL_VERSIONS]}
          current={currentDeckVersion}
          optionFormatter={(opt) => deckHashesToName[opt]}
          callback={(opt: string): void => {
            const next = { ...readSelectedVersions(), [deckKey]: opt };
            setLocalSetting("deckStatisticsVersions", JSON.stringify(next));
            setSelectedVersions(next);
          }}
        />
      </Section>
      <Section style={{ gridArea: "first-hand", flexDirection: "column" }}>
        <Separator>First Hand</Separator>
        <FirstHandTable decks={selectedDecks} />
      </Section>
      <DeckStatisticsTables
        decks={selectedDecks}
        allVersions={allDecksStats}
        selected={currentDeckVersion}
        versionLabels={deckHashesToName}
      />
      <Section
        style={{ padding: "16px", gridArea: "table", flexDirection: "column" }}
      >
        <Separator>Card Winrates</Separator>
        <div
          className="settings-note"
          style={{ margin: "auto", padding: "16px", textAlign: "center" }}
        >
          Cast WR and Sided In WR count games in which the card was cast. First
          Hand WR shows the game winrate with the card in the last recorded
          opening hand, the number of such games in parentheses, and how often
          the card was cast in those games with cast records. Sided Out WR
          counts games in which the sided-out card was absent from the cards
          played. Hand Impact compares the winrates with and without the card in
          the opening hand across games where it was in the deck. The difference
          is shown in percentage points.
        </div>
        <div className="card-wr-stats">
          <div className="card-wr-line">
            {headerGroups.map((headerGroup: any) => {
              return headerGroup.headers.map((column: any) => {
                return (
                  <div
                    key={`header-${column.class}`}
                    className={`card-wr-item ${column.class}`}
                    {...column.getHeaderProps(column.getSortByToggleProps())}
                  >
                    {column.Header}
                    <div
                      className={
                        column.isSorted
                          ? column.isSortedDesc
                            ? "sort-desc"
                            : "sort-asc"
                          : ""
                      }
                    />
                  </div>
                );
              });
            })}
          </div>
          {rows.map((row: any) => {
            prepareRow(row);
            const q = deck
              .getMainboard()
              .countFilter(
                "quantity",
                (card: CardObject) => row.original.cardObj?.GrpId == card.id
              );
            if (q > 0 && row.original.cardObj !== null) {
              return cardWinrateLine({ ...row.original, quantity: q });
            }
            return null;
          })}
          <div className="card-wr-line">
            {headerGroups.map((headerGroup: any) => {
              return headerGroup.headers.map((column: any) => {
                return (
                  <div
                    key={`header-line-${column.class}`}
                    className={`card-wr-item ${column.class}`}
                  >
                    {column.Header == "Mainboard" ? "Sideboard" : ""}
                  </div>
                );
              });
            })}
          </div>
          {rows.map((row: any) => {
            prepareRow(row);
            const q = deck
              .getSideboard()
              .countFilter(
                "quantity",
                (card: CardObject) => row.original.cardObj?.GrpId == card.id
              );
            if (q > 0 && row.original.cardObj !== null) {
              return cardWinrateLine({ ...row.original, quantity: q });
            }
            return null;
          })}
        </div>
      </Section>
    </div>
  );
}
