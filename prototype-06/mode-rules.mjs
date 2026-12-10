import * as combine from "./lesson.mjs";
export const modes = ["count5", "count10", "combine"];
export const isCount = mode => mode !== "combine";
export const widthsFor = mode => mode === "count5" ? [1,2,3,4,5] : mode === "count10" ? [6,7,8,9,10] : combine.widths;
export const defaultsFor = mode => ({
  ...combine.defaults, mode,
  min: mode === "count5" ? 1 : mode === "count10" ? 6 : combine.defaults.min,
  max: mode === "count5" ? 5 : 10,
  allowed: mode === "count5" ? [1] : mode === "count10" ? [5,1] : [...combine.defaults.allowed],
  fiveFirst: true, countVoice: false
});
export const unitFor = mode => mode === "count5" ? .70 / 5 : mode === "count10" ? .70 / 10 : 38 / 1080;
export const mustFive = s => s.mode === "count10" && s.fiveFirst;
export const choicesFor = (width, s) => isCount(s.mode) ? defaultsFor(s.mode).allowed : combine.choicesFor(width, s.allowed);
export function validate(s) {
  if (!modes.includes(s.mode)) return "学習を選んでください。";
  if (!isCount(s.mode)) return combine.validate(s);
  const widths = widthsFor(s.mode);
  return widths.includes(s.min) && widths.includes(s.max) && s.min <= s.max
    ? "" : "川幅は、この学習の範囲内で最小を最大以下にしてください。";
}
export function makeDeck(s, previous) {
  if (!isCount(s.mode)) return combine.makeDeck(s, previous);
  const deck = widthsFor(s.mode).filter(w => w >= s.min && w <= s.max);
  for (let i=deck.length-1; i>0; i--) {
    const j=Math.floor(Math.random()*(i+1)); [deck[i],deck[j]]=[deck[j],deck[i]];
  }
  if (deck.length>1 && deck[0]===previous) deck.push(deck.shift());
  return deck;
}
export function canAdd(width, parts, length, s) {
  return combine.totalLength(parts) < width && choicesFor(width,s).includes(length) &&
    (!mustFive(s) || parts.length > 0 || length === 5);
}
export function canRemove(parts, id, s) {
  return parts.some(p=>p.id===id) && !(mustFive(s) && parts.length>1 && parts[0].id===id);
}
export function isComplete(width, parts, s) {
  if (!isCount(s.mode)) return combine.isComplete(width,parts);
  return parts.length>0 && parts.every(p=>choicesFor(width,s).includes(p.length)) &&
    combine.totalLength(parts)===width && (!mustFive(s) || parts[0].length===5);
}
export function guideGroups(width,s) {
  return mustFive(s) ? [5,...Array(width-5).fill(1)] : Array(width).fill(1);
}
