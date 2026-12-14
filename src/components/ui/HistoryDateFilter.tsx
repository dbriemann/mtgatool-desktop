import { useDispatch, useSelector } from "react-redux";

import {
  DateOption,
  selectActiveSeason,
  selectDateOption,
  selectStartDate,
  setDateOption,
} from "../../redux/slices/FilterSlice";
import {
  ALL_TIME,
  CURRENT_SEASON,
  DATE_RANGES,
  SEASON_UNAVAILABLE,
} from "../../utils/dateRanges";
import DateRangeSelect from "./DateRangeSelect";

const OPTIONS: DateOption[] = [...DATE_RANGES, "Custom"];

export default function HistoryDateFilter({
  openCalendar,
}: {
  openCalendar: () => void;
}): JSX.Element {
  const dispatch = useDispatch();
  const current = useSelector(selectDateOption);
  const startDate = useSelector(selectStartDate);
  const season = useSelector(selectActiveSeason);

  return (
    <div
      style={{
        display: "flex",
        flexWrap: "wrap",
        alignItems: "center",
        gap: "8px",
      }}
    >
      <DateRangeSelect<DateOption>
        options={OPTIONS}
        current={current}
        onShowAll={() => dispatch(setDateOption(ALL_TIME))}
        onChange={(option) => {
          dispatch(setDateOption(option));
          if (option === "Custom") openCalendar();
        }}
      />
      {current === "Custom" && (
        <button type="button" className="button-simple" onClick={openCalendar}>
          From {startDate.toLocaleDateString()}
        </button>
      )}
      {current === CURRENT_SEASON && !season && (
        <span>{SEASON_UNAVAILABLE}</span>
      )}
    </div>
  );
}
