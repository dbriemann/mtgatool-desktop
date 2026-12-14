function preferredDeckHue(name: string): number {
  let hash = 0;
  for (let i = 0; i < name.length; i += 1) {
    // eslint-disable-next-line no-bitwise
    hash = (hash * 31 + name.charCodeAt(i)) | 0;
  }
  return ((hash % 360) + 360) % 360;
}

const NEIGHBOR_SEPARATION = 36;
const PREFERRED_SEPARATION = 24;

function hueDistance(a: number, b: number): number {
  const distance = Math.abs(a - b);
  return Math.min(distance, 360 - distance);
}

export default function assignDeckHues(
  ...series: string[][]
): Map<string, number> {
  const neighbors = new Map<string, Set<string>>();
  series.forEach((names) => {
    let previous: string | undefined;
    names.forEach((name) => {
      const adjacent = neighbors.get(name) ?? new Set<string>();
      neighbors.set(name, adjacent);
      if (previous !== undefined && previous !== name) {
        adjacent.add(previous);
        neighbors.get(previous)?.add(name);
      }
      previous = name;
    });
  });

  const hues = new Map<string, number>();
  neighbors.forEach((adjacent, name) => {
    const preferred = preferredDeckHue(name);
    const assigned = [...hues.values()].sort((a, b) => a - b);
    const adjacentHues = [...adjacent]
      .map((neighbor) => hues.get(neighbor))
      .filter((hue): hue is number => hue !== undefined);
    const neighborDistance = (candidate: number) =>
      adjacentHues.reduce(
        (distance, hue) => Math.min(distance, hueDistance(candidate, hue)),
        NEIGHBOR_SEPARATION
      );

    if (
      neighborDistance(preferred) === NEIGHBOR_SEPARATION &&
      assigned.every(
        (hue) => hueDistance(preferred, hue) >= PREFERRED_SEPARATION
      )
    ) {
      hues.set(name, preferred);
      return;
    }

    // Midpoints between assigned hues are all unused. Favor contrast with
    // adjacent bands first, then room from the rest of the palette.
    let bestDistance = -1;
    let widest = 0;
    let chosen = preferred;
    assigned.forEach((hue, i) => {
      const next = assigned[i + 1] ?? assigned[0] + 360;
      const gap = next - hue;
      const candidate = (hue + gap / 2) % 360;
      const distance = neighborDistance(candidate);
      if (
        distance > bestDistance ||
        (distance === bestDistance && gap > widest)
      ) {
        bestDistance = distance;
        widest = gap;
        chosen = candidate;
      }
    });
    hues.set(name, chosen);
  });
  return hues;
}
