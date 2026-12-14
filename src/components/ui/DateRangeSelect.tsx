import { DateRange } from "../../utils/dateRanges";
import Select from "./Select";

export default function DateRangeSelect<T extends DateRange | "Custom">({
  options,
  current,
  onShowAll,
  onChange,
}: {
  options: T[];
  current: T;
  onShowAll: () => void;
  onChange: (option: T) => void;
}): JSX.Element {
  return (
    <div
      style={{
        display: "flex",
        flexWrap: "wrap",
        alignItems: "center",
        gap: "8px",
      }}
    >
      <span>Date range</span>
      <Select<T>
        style={{ width: "145px" }}
        options={options}
        current={current}
        callback={onChange}
      />
      <button type="button" className="button-simple" onClick={onShowAll}>
        Show all
      </button>
    </div>
  );
}
