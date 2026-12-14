import { MatchData } from "../../../components/views/history/convertDbMatchData";
import getLocalSetting from "../../../utils/getLocalSetting";
import doHistoryFilter from "../../../utils/tables/doHistoryFilter";
import store from "../../stores/rendererStore";
import filterSlice, {
  selectDeckMatchFilters,
  selectFilterDateBounds,
  selectMatchDataFilters,
  setDateOption,
  setEvents,
} from "../FilterSlice";

it("applies season dates to the shared match filters and resets only the date", () => {
  const now = Date.now();
  const season = { ordinal: 1, start: now - 1000, end: now + 1000 };
  const filter = filterSlice.reducer(undefined, setEvents("Ladder"));
  const initial = store.getState();
  const state = {
    ...initial,
    filter: filterSlice.reducer(filter, setDateOption("Current season")),
    mainData: { ...initial.mainData, seasons: { 1: season } },
  };
  const matches = [
    { eventId: "Ladder", timestamp: season.start - 1 },
    { eventId: "Play", timestamp: season.start },
    { eventId: "Ladder", timestamp: season.start },
    { eventId: "Ladder", timestamp: season.end },
  ] as MatchData[];

  expect(selectFilterDateBounds(state)).toEqual({
    start: season.start,
    end: season.end,
  });
  expect(doHistoryFilter(matches, selectMatchDataFilters(state))).toEqual([
    matches[2],
  ]);

  expect(doHistoryFilter(matches, selectDeckMatchFilters(state))).toEqual([
    matches[1],
    matches[2],
  ]);

  const reset = {
    ...state,
    filter: filterSlice.reducer(state.filter, setDateOption("All time")),
  };
  expect(getLocalSetting("filterDateOption")).toBe("All time");
  expect(doHistoryFilter(matches, selectMatchDataFilters(reset))).toEqual([
    matches[0],
    matches[2],
    matches[3],
  ]);
});
