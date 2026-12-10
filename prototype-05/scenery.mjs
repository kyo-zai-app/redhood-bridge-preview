const leftCut = .311;
const rightCut = .688;
const groundLine = .738;

export function paintScenery(canvas, image, {left, right}, width, height) {
  if (canvas.width !== width || canvas.height !== height) {
    canvas.width = width;
    canvas.height = height;
  }
  const context = canvas.getContext("2d", {alpha: false});
  const cover = Math.max(width / image.width, height / image.height);
  const narrowBankCoverage = width * .465 / (leftCut * image.width);
  const scale = Math.max(cover, Math.min(narrowBankCoverage, cover * 1.22));
  const imageHeight = image.height * scale;
  const top = (height - imageHeight) * groundLine;

  const sourceLeft = leftCut * image.width;
  const sourceRight = rightCut * image.width;

  function drawStrip(leftEdge, rightEdge, y, end) {
    const riverLeft = Math.round(leftEdge * width);
    const riverRight = Math.round(rightEdge * width);
    const sourceY = (y - top) / scale;
    const sourceHeight = (end - y) / scale;
    // Crop each original bank from its river edge outward. A full bank can
    // widen slightly on screens where the source strip does not reach the edge.
    const leftWidth = Math.min(sourceLeft, riverLeft / scale);
    const rightWidth = Math.min(image.width - sourceRight, (width - riverRight) / scale);
    context.drawImage(image, sourceLeft - leftWidth, sourceY, leftWidth, sourceHeight,
      0, y, riverLeft, end - y);
    context.drawImage(image, sourceLeft, sourceY, sourceRight - sourceLeft, sourceHeight,
      riverLeft, y, riverRight - riverLeft, end - y);
    context.drawImage(image, sourceRight, sourceY, rightWidth, sourceHeight,
      riverRight, y, width - riverRight, end - y);
  }

  // Leave some room for the distant trees even when the foreground is a
  // two-unit creek. The bend finishes at the walking line, where the bridge
  // and the feet still meet the original banks.
  const farLeft = Math.min(left, .395);
  if (farLeft === left) {
    drawStrip(left, right, 0, height);
    return;
  }
  const start = Math.round(height * .46);
  const end = Math.round(height * groundLine);
  drawStrip(farLeft, 1 - farLeft, 0, start);
  for (let y = start; y < end; y += 2) {
    const progress = (y - start) / (end - start);
    const bend = progress * progress * (3 - 2 * progress);
    const shore = farLeft + (left - farLeft) * bend;
    drawStrip(shore, 1 - shore, y, Math.min(y + 2, end));
  }
  drawStrip(left, right, end, height);
}

export function paintJourneyScenery(context, current, next, transition, pan, offset) {
  const {width, height} = current;
  if (pan * width < .5) {
    context.drawImage(current, 0, 0);
    return;
  }
  if ((offset - pan) * width < .5) {
    context.drawImage(next, 0, 0);
    return;
  }

  // Keep the still views independent. During the pan only, feather a narrow
  // join inside the shared screen strip of dry land. A dedicated connecting
  // forest can eventually replace this temporary composition.
  context.drawImage(current, -pan * width, 0);
  const overlap = (1 - offset) * width;
  const center = overlap * (1 - pan / offset);
  const feather = Math.min(width * .024, center, overlap - center);
  const mask = transition.getContext("2d");
  mask.globalCompositeOperation = "copy";
  mask.drawImage(next, 0, 0);
  mask.globalCompositeOperation = "destination-in";
  const blend = mask.createLinearGradient(center - feather, 0, center + feather, 0);
  blend.addColorStop(0, "transparent");
  blend.addColorStop(1, "black");
  mask.fillStyle = blend;
  mask.fillRect(0, 0, width, height);
  context.drawImage(transition, (offset - pan) * width, 0);
}
