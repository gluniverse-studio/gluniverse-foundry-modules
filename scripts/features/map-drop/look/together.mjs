/**
 * What was dropped together and belongs together: the floors of one place, and the same map by
 * day and by night, large and small, with squares and without. From the studio's own VTT
 * (`apps/web/src/dropped/look/together.ts`).
 */
const area = ({ width, height }) => width * height;
const isSameShape = (one, other) =>
  Math.abs((one.width / one.height) * (other.height / other.width) - 1) < 0.02;
/** Puts pictures of the same map together: `best` to play on, `squaresFrom` to read its squares from. */
export function sameMaps(all) {
  const groups = [];
  for (const one of all) {
    const known = groups.find(([first]) => first && isSame(first, one));
    if (known) known.push(one);
    else groups.push([one]);
  }
  return groups.map((group) => {
    // A map with the GM's notes on it is never the one to play on when there is another.
    const open = group.filter(({ name }) => !name.isForGm);
    const usable = open.length > 0 ? open : group;
    const isClean = ({ isPrinted }) => !isPrinted;
    const bestOf = (from) =>
      from.toSorted(
        (one, other) => Number(isClean(other)) - Number(isClean(one)) || area(other) - area(one),
      )[0];
    const byTime = ["day", "night"].flatMap((time) => {
      const those = usable.filter(({ name }) => name.time === time);
      return those.length > 0 ? [{ time, id: bestOf(those).id }] : [];
    });
    const plain = usable.filter(({ name }) => name.time === undefined);
    const best =
      byTime.find(({ time }) => time === "day")?.id ?? bestOf(plain.length > 0 ? plain : usable).id;
    const printed = usable
      .filter(({ isPrinted }) => isPrinted)
      .toSorted((one, other) => area(other) - area(one))[0];
    const times = byTime.length > 1 ? byTime : [];
    const used = new Set([best, ...times.map(({ id }) => id)]);
    return {
      ...{ best, squaresFrom: printed?.id ?? best, times },
      spare: group.filter(({ id }) => !used.has(id)).map(({ id }) => id),
      floor: group[0]?.name.floor,
    };
  });
}
const isSame = (one, other) =>
  one.name.stem !== "" &&
  one.name.stem === other.name.stem &&
  one.name.floor === other.name.floor &&
  isSameShape(one, other);
/** Maps with one name and different floors. They are offered as one place. */
export function floorsIn(all, maps) {
  const places = new Map();
  for (const { best, floor } of maps) {
    const stem = all.find(({ id }) => id === best)?.name.stem;
    if (floor === undefined || stem === undefined) continue;
    places.set(stem, [...(places.get(stem) ?? []), { id: best, floor }]);
  }
  return [...places]
    .filter(([, floors]) => new Set(floors.map(({ floor }) => floor)).size > 1)
    .map(([stem, floors]) => ({
      stem,
      ids: floors.toSorted((one, other) => one.floor - other.floor).map(({ id }) => id),
    }));
}
