/* eslint-disable no-param-reassign */

import { createSelector, createSlice, PayloadAction } from "@reduxjs/toolkit";

import { Sort } from "../../components/SortControls";
import { MatchData } from "../../components/views/history/convertDbMatchData";
import { StatsDeck } from "../../types/dbTypes";
import {
  Filters,
  FilterTypeBase,
  StringFilterType,
} from "../../types/genericFilterTypes";
import {
  ALL_TIME,
  DATE_RANGES,
  DateRange,
  getActiveSeason,
  getDateBounds,
} from "../../utils/dateRanges";
import getLocalSetting from "../../utils/getLocalSetting";
import setLocalSetting from "../../utils/setLocalSetting";
import setFilter from "../../utils/tables/filters/setFilter";
import { AppState } from "../stores/rendererStore";

export type DateOption = DateRange | "Custom";

function readDateOption(): DateOption {
  const saved = getLocalSetting("filterDateOption");
  switch (saved) {
    case "Last 24 hours":
    case "Last day":
      return "Last 24h";
    case "Last 30 days":
      return "Last month";
    case "Last Year":
      return "Last year";
    case "Custom":
      return saved;
    default:
      return DATE_RANGES.find((range) => range === saved) ?? ALL_TIME;
  }
}

const calculateAllMatchDataFilters = (): Filters<MatchData> => {
  const filters: FilterTypeBase[] = [];
  const playerFilter: StringFilterType<MatchData> = {
    type: "string",
    id: "uuid",
    value: {
      string: getLocalSetting("playerId") || "",
      not: false,
      exact: false,
    },
  };
  console.log("setting playerId to ", getLocalSetting("playerId") || "");
  filters.push(playerFilter);

  const eventFilter: StringFilterType<MatchData> = {
    type: "string",
    id: "eventId",
    value: {
      string: getLocalSetting("filterEventOptions"),
      not: false,
      exact: getLocalSetting("filterEventOptions") !== "",
    },
  };
  filters.push(eventFilter);

  return <Filters<MatchData>>filters;
};

const calculateAllDeckFilters = (): Filters<StatsDeck> => {
  return <Filters<StatsDeck>>[];
};

const initialFilterState = {
  startDate: new Date(parseInt(getLocalSetting("filterDate"), 10)),
  dateOption: readDateOption() as DateOption,
  eventsFilter: getLocalSetting("filterEventOptions"),
  matchDataFilters: calculateAllMatchDataFilters(),
  deckFilters: calculateAllDeckFilters(),
  deckSort: {
    key: "lastUsed",
    sort: -1,
  } as Sort<StatsDeck>,
};

type FilterState = typeof initialFilterState;
const filterSlice = createSlice({
  name: "filters",
  initialState: initialFilterState,
  reducers: {
    setDate: (state: FilterState, action: PayloadAction<Date>): void => {
      state.startDate = action.payload;
      setLocalSetting("filterDate", action.payload.getTime().toString());
    },
    setDateOption: (
      state: FilterState,
      action: PayloadAction<DateOption>
    ): void => {
      state.dateOption = action.payload;
      setLocalSetting("filterDateOption", action.payload);
    },
    setEvents: (state: FilterState, action: PayloadAction<string>): void => {
      state.eventsFilter = action.payload;
      const newFilters = setFilter(state.matchDataFilters, {
        type: "string",
        id: "eventId",
        value: {
          string: action.payload,
          not: false,
          exact: action.payload !== "",
        },
      });
      setLocalSetting("filterEventOptions", action.payload);
      state.matchDataFilters = newFilters;
    },
    setMatchDataFilters: (
      state: FilterState,
      action: PayloadAction<Filters<MatchData>>
    ): void => {
      state.matchDataFilters = action.payload;
    },
    setDecksFilters: (
      state: FilterState,
      action: PayloadAction<Filters<StatsDeck>>
    ): void => {
      state.deckFilters = action.payload;
    },
    resetDecksFilters: (state: FilterState): void => {
      state.deckFilters = calculateAllDeckFilters();
    },
    setDeckSort: (
      state: FilterState,
      action: PayloadAction<Sort<StatsDeck>>
    ): void => {
      state.deckSort = action.payload;
    },
  },
});

export const {
  setDate,
  setDateOption,
  setEvents,
  setMatchDataFilters,
  setDecksFilters,
  setDeckSort,
} = filterSlice.actions;

// Selectors

export const selectStartDate = (state: AppState) => {
  return state.filter.startDate;
};
export const selectDateOption = (state: AppState): DateOption => {
  return state.filter.dateOption;
};

export const selectActiveSeason = createSelector(
  [(state: AppState) => state.mainData.seasons],
  (seasons) => getActiveSeason(seasons)
);

export const selectFilterDateBounds = createSelector(
  [selectDateOption, selectStartDate, selectActiveSeason],
  (dateOption, startDate, activeSeason) =>
    dateOption === "Custom"
      ? { start: startDate.getTime(), end: Infinity }
      : getDateBounds(dateOption, activeSeason)
);

export const selectMatchDataFilters = createSelector(
  [
    (state: AppState) => state.filter.matchDataFilters,
    selectFilterDateBounds,
    selectDateOption,
  ],
  (filters, { start, end }, option): Filters<MatchData> => {
    const datedFilters = setFilter(filters, {
      type: "minmax",
      id: "timestamp",
      value: {
        value: start,
        mode: option === "Custom" ? ">" : ">=",
        not: false,
      },
    });
    if (end === Infinity) return datedFilters;
    return [
      ...datedFilters,
      {
        type: "minmax",
        id: "timestamp",
        value: { value: end, mode: "<", not: false },
      },
    ];
  }
);

export const selectDeckMatchFilters = createSelector(
  [selectMatchDataFilters],
  (filters) => filters.filter((filter) => filter.id !== "eventId")
);

export default filterSlice;
