/**
 * Street names the way street signs write them: "West 135th Street" is "W 135th St", "Crenshaw Boulevard" is
 * "Crenshaw Blvd". Only the last word (the kind of street) and a leading compass word are shortened; the name itself
 * never is, so "West Street" stays "West St" and "Avenue 26" stays as it is. The short forms are the US Postal
 * Service's (Publication 28), which street signs follow.
 */
export const STREET_KINDS = [['Boulevard', 'Blvd'], ['Street', 'St'], ['Avenue', 'Ave'], ['Place', 'Pl'], ['Drive', 'Dr'], ['Road', 'Rd'],
  ['Court', 'Ct'], ['Lane', 'Ln'], ['Highway', 'Hwy'], ['Parkway', 'Pkwy'], ['Freeway', 'Fwy'], ['Expressway', 'Expy'], ['Terrace', 'Ter'],
  ['Circle', 'Cir'], ['Trail', 'Trl'], ['Square', 'Sq']];
export const COMPASS = [['North', 'N'], ['South', 'S'], ['East', 'E'], ['West', 'W']];

/** The sign form of one name. */
export function signName(name) {
  let s = String(name ?? '');
  const kind = STREET_KINDS.find(([long]) => s.endsWith(` ${long}`));
  if (kind) s = `${s.slice(0, -kind[0].length)}${kind[1]}`;
  const way = COMPASS.find(([long]) => s.startsWith(`${long} `));
  // A compass word is shortened only when a name and a kind follow it: "West St" is a street called West.
  if (way && s.slice(way[0].length + 1).includes(' ')) s = `${way[1]}${s.slice(way[0].length)}`;
  return s;
}

/** The same as a MapLibre expression, for a 'text-field'. `name` is the expression that gives the full name. */
export function signNameExpression(name) {
  const n = ['var', 'n']; const s = ['var', 's'];
  const kinds = STREET_KINDS.flatMap(([long, short]) => [
    ['==', ['slice', n, -(long.length + 1)], ` ${long}`], ['concat', ['slice', n, 0, ['-', ['length', n], long.length]], short]]);
  const ways = COMPASS.flatMap(([long, short]) => [
    ['all', ['==', ['slice', s, 0, long.length + 1], `${long} `], ['>=', ['index-of', ' ', s, long.length + 1], 0]], ['concat', short, ['slice', s, long.length]]]);
  return ['let', 'n', ['to-string', name], ['let', 's', ['case', ...kinds, n], ['case', ...ways, s]]];
}
