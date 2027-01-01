/**
 * What a map's file name, and the folder it is in, say about it. From the studio's own VTT
 * (`apps/web/src/dropped/look/names.ts`), with what only tells kinds of pictures apart left out.
 */
const floors = [
  [/\b(?:level|floor|lvl|storey) ?(\d{1,2})\b/, Number],
  [/\b(\d{1,2})(?:st|nd|rd|th) (?:level|floor|storey)\b/, Number],
  [/\b(first|ground) (?:level|floor)\b/, () => 1],
  [/\bsecond (?:level|floor)\b/, () => 2],
  [/\bthird (?:level|floor)\b/, () => 3],
  [/\b(basement|cellar|crypts?|sewers?|undercroft)\b/, () => 0],
  [/\b(attic|roof|rooftop|top)\b/, () => 90],
];
const nights = /\b(night|midnight|moonlit|nighttime)\b/;
const days = /\b(day|daytime|noon|sunny)\b/;
const noGrid = /\b(no|non|un|without) ?grid(ded)?\b|\bgridless\b/;
const aGrid = /\b(sq|with|w|heavy|hvy)? ?grid(ded)?\b|\bw ?g\b/;
const forGm = /\b(gm|dm)( (map|version|only))?\b/;
/** Words that only say how large a file is or which try it was. */
const besides =
  /\b(hi|high|lo|low|hd|ld|h|l)( res(olution)?)?\b|\b\d ?k\b|\bres\b|\b\d+ ?(ppi|dpi|px)\b|\bvtt\b|\bfvtt\b|\bmaps?\b|\bcopy\b|\bfinal\b|\bversion\b/g;
/** Lower case, with everything that joins words as a space. `BloodMines_2` is `blood mines 2`. */
const plain = (name) =>
  name
    .replace(/([a-z])([A-Z])/g, "$1 $2")
    .toLowerCase()
    .replace(/[^\p{L}\p{N}]+/gu, " ")
    .trim();
const sizeIn = /(?<![\d.])(\d{1,3}) ?[x×] ?(\d{1,3})(?![\d])/i;
/** What is in a path such as `Maps/Crypt 30x20 night.png`. `size` is `30x20` in squares, whichever way round; `pixels` is `140ppi`. */
export function readName(path) {
  const parts = path.split(/[\\/]/).filter(Boolean);
  const file = (parts.at(-1) ?? "").replace(/\.[a-z0-9]{2,6}$/i, "");
  const name = plain(file);
  const folders = parts.slice(-3, -1).map(plain);
  const [, first, second] = sizeIn.exec(file) ?? [];
  const size = [Number(first), Number(second)];
  const isSize = size.every((side) => side >= 5 && side <= 300);
  const pixels = Number(/\b(\d{2,3}) ?(?:ppi|px|dpi)\b/.exec(name)?.[1]);
  const all = [name, ...folders];
  const floor = floors.flatMap(([pattern, read]) => {
    const found = pattern.exec(name);
    return found ? [read(found[1] ?? "")] : [];
  })[0];
  return {
    size: isSize ? size : undefined,
    pixels: pixels >= 20 && pixels <= 400 ? pixels : undefined,
    hasGrid: hasGridIn(all),
    time: nights.test(name) ? "night" : days.test(name) ? "day" : undefined,
    isForGm: forGm.test(name),
    ...placeOf(file, folders.at(-1) ?? "", floor),
  };
}
/** Which place it is, and which floor of it. `Mill/Basement.jpg` is a floor of the mill. */
function placeOf(file, folder, floor) {
  const stem = stemOf(file) || (floor === undefined ? "" : stemOf(folder));
  if (stem || floor === undefined || /\d/.test(file)) return { stem, floor };
  // `Crypt.jpg` on its own is a crypt, and not the lowest floor of something without a name.
  return { stem: stemOf(file, []), floor: undefined };
}
/** The nearest that says something: the name, then its folder. */
function hasGridIn(texts) {
  for (const text of [texts[0], ...texts.slice(1).reverse()]) {
    if (text === undefined) continue;
    if (noGrid.test(text)) return false;
    if (aGrid.test(text)) return true;
  }
  return undefined;
}
const ofItsKind = /\b(battle ?maps?|tokens?|portraits?|cut ?outs?|transparent|handouts?)\b/;
/**
 * A name for what is made of a file, without what only says how the file was made:
 * `MW18 - Old_Warehouse 40x30 Grid H-res.jpg` is `MW18 Old Warehouse`.
 */
export function titleOf(path) {
  const file = (path.split(/[\\/]/).at(-1) ?? "").replace(/\.[a-z0-9]{2,6}$/i, "");
  const words = file
    .replace(sizeIn, " ")
    .replace(/([a-z])([A-Z])/g, "$1 $2")
    .replace(/[^\p{L}\p{M}\p{N}'’&!?,]+/gu, " ")
    .trim();
  const without = [noGrid, aGrid, ofItsKind, besides].reduce(
    (left, pattern) => left.replace(new RegExp(pattern, "gi"), " "),
    words,
  );
  const title = (/\p{L}/u.test(without) ? without : words).replace(/\s+/g, " ").trim().slice(0, 80);
  return title === "" ? "Untitled" : title.charAt(0).toUpperCase() + title.slice(1);
}
function stemOf(file, floorWords = floors.map(([pattern]) => pattern)) {
  const name = plain(file.replace(sizeIn, " "));
  const without = [nights, days, noGrid, aGrid, forGm, ...floorWords];
  return without
    .reduce((left, pattern) => left.replace(new RegExp(pattern, "g"), " "), name)
    .replace(besides, " ")
    .replace(/\s+/g, " ")
    .trim();
}
