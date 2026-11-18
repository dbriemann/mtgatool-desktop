/* eslint-disable no-bitwise */
import _ from "lodash";

import { InBoolFilter } from "../../../types/filterTypes";
import { FilterKeys } from "../../../types/utility";

export default function inBoolFilterFn<D>(
  rows: D[],
  filterValue: InBoolFilter,
  key: FilterKeys<D, boolean | null>
): D[] {
  const F = filterValue.value;
  return rows.filter((row) => {
    const R = row[key] as unknown as boolean | null;

    let ret: number | boolean = true;
    if (filterValue.mode == "=") ret = R === F;
    if (filterValue.mode == ":") ret = R === F;
    return filterValue.not ? !ret : ret;
  });
}
