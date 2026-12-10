export const widths = Array.from({length: 19}, (_, index) => index + 2);
export const lengths = [1, 2, 3, 4, 5, 6, 7, 8, 9];

export const runStyles = ["current", "storybook", "bounce"];

export const quantityModes = ["width", "remaining", "both", "hidden"];

export const defaults = {
  min: 5, max: 10, allowed: [1, 2, 3, 4, 5, 6],
  quantity: "width", runStyle: "current", backgroundUndo: true, numbers: true, divisions: true, sound: true, simple: false
};

export const choicesFor = (width, allowed) => allowed.filter(length => length !== width);

export function hasSolution(width, allowed) {
  const choices = choicesFor(width, allowed);
  const reachable = Array(width + 1).fill(false);
  reachable[0] = true;
  for (let sum = 1; sum <= width; sum++) {
    reachable[sum] = choices.some(length => length <= sum && reachable[sum - length]);
  }
  // With equal-length pieces excluded, any solution takes at least two pieces.
  return reachable[width];
}

export function validate(settings) {
  if (!widths.includes(settings.min) || !widths.includes(settings.max) || settings.min > settings.max) {
    return "川幅は、最小を最大以下にしてください。";
  }
  if (!Array.isArray(settings.allowed) || !settings.allowed.length ||
      settings.allowed.some(length => !lengths.includes(length))) {
    return "使える木をひとつ以上選んでください。";
  }
  const unsolvable = widths.filter(width =>
    width >= settings.min && width <= settings.max && !hasSolution(width, settings.allowed));
  return unsolvable.length ? `川幅 ${unsolvable.join("・")} を作れるように、使える木を選んでください。` : "";
}

export function makeDeck(settings, previous) {
  const deck = widths.filter(width => width >= settings.min && width <= settings.max);
  for (let i = deck.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [deck[i], deck[j]] = [deck[j], deck[i]];
  }
  if (deck.length > 1 && deck[0] === previous) deck.push(deck.shift());
  return deck;
}

export const totalLength = parts => parts.reduce((total, part) => total + part.length, 0);
export const isComplete = (width, parts) => parts.length >= 2 && totalLength(parts) === width;
