import { DbSeasons } from "../types/dbTypes";

export const ALL_TIME = "All time";
export const CURRENT_SEASON = "Current season";
export const SEASON_UNAVAILABLE =
  "Current season dates are unavailable. Open MTG Arena to refresh them.";

const RANGE_DAYS = {
  [ALL_TIME]: Infinity,
  "Last 24h": 1,
  "Last 2 weeks": 14,
  "Last month": 30,
  "Last year": 365.25,
  [CURRENT_SEASON]: 0,
};

export type DateRange = keyof typeof RANGE_DAYS;
export const DATE_RANGES = Object.keys(RANGE_DAYS) as DateRange[];

export function getActiveSeason(seasons: DbSeasons, now = Date.now()) {
  const latest = Object.values(seasons).reduce<DbSeasons[number] | undefined>(
    (current, season) => {
      if (season.start <= 0 || season.start > now) return current;
      return !current || season.start > current.start ? season : current;
    },
    undefined
  );
  return latest && (!latest.end || now < latest.end) ? latest : undefined;
}

export function getDateBounds(
  range: DateRange,
  season: ReturnType<typeof getActiveSeason>,
  now = Date.now()
): { start: number; end: number } {
  if (range === CURRENT_SEASON) {
    return { start: season?.start ?? Infinity, end: season?.end || Infinity };
  }
  return { start: now - RANGE_DAYS[range] * 86400000, end: Infinity };
}
