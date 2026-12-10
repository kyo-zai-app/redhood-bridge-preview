// The atlas records root distance in stride units. Position and pose use the
// same sample so a planted boot stays in place while the sprite advances.
export function planCrossing(distance, spriteWidth, motion) {
  const stridePixels = motion.stride / 1024 * spriteWidth;
  const ideal = distance / stridePixels + motion.endOffset;
  // Prefer the shorter count when adjacent counts are nearly tied.
  return Math.max(4, 2 * Math.floor((ideal + .90) / 2));
}

export function crossingFrame(progress, steps, motion) {
  const {clips, samplesPerStep, endOffset} = motion;
  const total = steps - endOffset;
  const count = steps * samplesPerStep;
  const position = Math.min(1, Math.max(0, progress)) * steps;
  const ease = value => value - .60 * value * (1 - value) ** 2;
  const phase = position < 1 ? ease(position) :
    position > steps - 1 ? steps - ease(steps - position) : position;
  const frame = Math.min(count, Math.floor(phase * samplesPerStep));
  const strip = 2 * samplesPerStep;
  if (frame < strip) return {clip: "start", frame, progress: clips.start[frame] / total};
  if (frame >= count - strip) {
    const local = frame - count + strip;
    return {clip: "stop", frame: local, progress: (steps - 2 + clips.stop[local]) / total};
  }
  const local = frame % strip;
  return {clip: "loop", frame: local, progress: (Math.floor(frame / strip) * 2 + clips.loop[local]) / total};
}
