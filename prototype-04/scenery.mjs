const normalCuts = [.311, .688];
const mirroredCuts = [1 - normalCuts[1], 1 - normalCuts[0]];
const groundLine = .738;

export function sceneryImages(image) {
  const mirror = document.createElement("canvas");
  mirror.width = image.width;
  mirror.height = image.height;
  const context = mirror.getContext("2d");
  context.translate(image.width, 0);
  context.scale(-1, 1);
  context.drawImage(image, 0, 0);
  return [image, mirror];
}

export function paintScenery(canvas, images, layout, width, height) {
  if (canvas.width !== width || canvas.height !== height) {
    canvas.width = width;
    canvas.height = height;
  }
  const context = canvas.getContext("2d", {alpha: false});
  const image = images[Number(layout.mirrored)];
  const cuts = layout.mirrored ? mirroredCuts : normalCuts;
  // Use the same scale in both directions on land. On a short screen, crop
  // the top and bottom around the footpath rather than stretching the trees.
  const cover = Math.max(width / image.width, height / image.height);
  // A small fixed zoom on taller screens leaves enough source bank to
  // frame the narrowest creek without doubling the trees at the outer edge.
  const bankCoverage = width / (image.width * .67);
  const scale = Math.max(cover, Math.min(bankCoverage, height / image.height * 1.23));
  const imageWidth = image.width * scale;
  const imageHeight = image.height * scale;
  const top = (height - imageHeight) * groundLine;

  function bank(from, to, shore, cut, art) {
    const start = Math.max(0, Math.round(from * width));
    const end = Math.min(width, Math.round(to * width));
    if (end <= start) return;
    const origin = shore * width - cut * imageWidth;
    context.save();
    context.beginPath();
    context.rect(start, 0, end - start, height);
    context.clip();
    context.drawImage(art, origin, top, imageWidth, imageHeight);
    // The initial bank of a narrow river can extend past the source edge.
    // Continue a small border strip by reflecting the unchanged texture.
    if (start < origin || end > origin + imageWidth) {
      const edge = start < origin ? origin : origin + imageWidth;
      context.translate(2 * edge, 0);
      context.scale(-1, 1);
      context.drawImage(art, origin, top, imageWidth, imageHeight);
    }
    context.restore();
  }

  const other = images[Number(!layout.mirrored)];
  const otherCuts = layout.mirrored ? normalCuts : mirroredCuts;
  // Adjacent rivers alternate the art's orientation. Their shared bank
  // uses the same source texture from each end, meeting at equal distance
  // from the two shores. The join stays in the same place in the forest.
  const leftJoin = layout.previousShore === undefined ? 0 : (layout.previousShore + layout.left) / 2;
  const rightJoin = layout.nextShore === undefined ? 1 : (layout.nextShore + layout.right) / 2;
  if (layout.previousShore !== undefined) bank(0, leftJoin, layout.previousShore, otherCuts[1], other);
  bank(leftJoin, layout.left, layout.left, cuts[0], image);
  const riverLeft = Math.round(layout.left * width);
  const riverRight = Math.round(layout.right * width);
  context.drawImage(image, cuts[0] * image.width, 0, (cuts[1] - cuts[0]) * image.width, image.height,
    riverLeft, top, riverRight - riverLeft, imageHeight);
  bank(layout.right, rightJoin, layout.right, cuts[1], image);
  if (layout.nextShore !== undefined) bank(rightJoin, 1, layout.nextShore, otherCuts[0], other);
}
