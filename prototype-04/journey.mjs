const strideInSprite = 440 / 1024;
const ease = t => t * t * (3 - 2 * t);

export const riverSpacing = (oldRight, newLeft) => Math.max(oldRight, 1 - newLeft) + .014;

export function planJourney(oldRight, newLeft, bankOffset, sceneWidth, spriteWidth, short) {
  // Keep both rivers out of the shared strip. Only the two grassy banks
  // overlap there, so the paper textures can meet while the camera follows.
  const offset = riverSpacing(oldRight, newLeft);
  const start = oldRight + bankOffset;
  const distance = offset + newLeft - bankOffset - start;
  const steps = Math.max(1, Math.round(distance * sceneWidth / (spriteWidth * strideInSprite)));
  const safeEdge = Math.max(start, 1 - .43 * spriteWidth / sceneWidth);
  const lead = Math.min(.20, .96 / steps, .70 * (safeEdge - start) / distance);
  const duration = (short ? 440 : 660) + Math.min(short ? 80 : 165, Math.max(0, steps - 3) * (short ? 12 : 25));
  return {offset, start, distance, steps, lead, duration};
}

export function journeyFrame(plan, fraction, samples, sceneWidth, spriteWidth) {
  const progress = Math.max(0, Math.min(1, fraction));
  const phase = Math.floor(progress * plan.steps * samples + 1e-9);
  const walk = phase / (plan.steps * samples);
  const cameraProgress = Math.max(0, (progress - plan.lead) / (1 - plan.lead));
  const worldX = plan.start + plan.distance * walk;
  const safeEdge = Math.max(plan.start, 1 - .43 * spriteWidth / sceneWidth);
  const pan = Math.max(ease(cameraProgress) * plan.offset, worldX - safeEdge);
  return {
    pan,
    x: worldX - pan,
    frame: phase % (2 * samples),
    scale: plan.distance * sceneWidth / (spriteWidth * strideInSprite * plan.steps)
  };
}
