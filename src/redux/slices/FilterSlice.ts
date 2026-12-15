/* eslint-disable no-param-reassign */

import { createSelector, createSlice, PayloadAction } from "@reduxjs/toolkit";

import { Sort } from "../../components/SortControls";
import { MatchData } from "../../components/views/history/convertDbMatchData";
import { StatsDeck } from "../../types/dbTypes";
import { Filters } from "../../types/genericFilterTypes";
import {
  ALL_TIME,
  DATE_RANGES,
  DateRange,
  getActiveSeason,
  getDateBounds,
} from "../../utils/dateRanges";
import getLocalSetting from "../../utils/getLocalSetting";
import setLocalSetting from "../../utils/setLocalSetting";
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

const initialFilterState = {
  startDate: new Date(parseInt(getLocalSetting("filterDate"), 10)),
  dateOption: readDateOption() as DateOption,
  eventsFilter: getLocalSetting("filterEventOptions"),
  deckFilters: [] as Filters<StatsDeck>,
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
      setLocalSetting("filterEventOptions", action.payload);
    },
    setDecksFilters: (
      state: FilterState,
      action: PayloadAction<Filters<StatsDeck>>
    ): void => {
      state.deckFilters = action.payload;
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

export const selectDeckMatchFilters = createSelector(
  [selectFilterDateBounds, selectDateOption],
  ({ start, end }, option): Filters<MatchData> => {
    const filters: Filters<MatchData> = [
      {
        type: "minmax",
        id: "timestamp",
        value: {
          value: start,
          mode: option === "Custom" ? ">" : ">=",
          not: false,
        },
      },
    ];
    if (end !== Infinity) {
      filters.push({
        type: "minmax",
        id: "timestamp",
        value: { value: end, mode: "<", not: false },
      });
    }
    return filters;
  }
);

export const selectMatchDataFilters = createSelector(
  [selectDeckMatchFilters, (state: AppState) => state.filter.eventsFilter],
  (dateFilters, event): Filters<MatchData> =>
    event
      ? [
          ...dateFilters,
          {
            type: "string",
            id: "eventId",
            value: { string: event, exact: true, not: false },
          },
        ]
      : dateFilters
);

export default filterSlice;
