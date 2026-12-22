'use strict';

// Display names and art for bots that fill empty seats.
const NAMES = [
  'Rani', 'Arjun', 'Meera', 'Kabir', 'Zara', 'Ishaan', 'Leela', 'Rohan', 'Anaya', 'Vikram',
  'Sana', 'Aarav', 'Noor', 'Dev', 'Kiara', 'Raj', 'Tara', 'Omar', 'Priya', 'Farhan',
];
const FRAMES = ['frame_gold', 'frame_ruby', 'frame_emerald', 'frame_sapphire', 'frame_amethyst', 'frame_ivory'];

/** @param taken names already at the table, so no two seats share one. */
function pick(taken = []) {
  const free = NAMES.filter((n) => !taken.includes(n));
  const name = free[Math.floor(Math.random() * free.length)];
  const avatar = 1 + Math.floor(Math.random() * 24);
  const frame = FRAMES[Math.floor(Math.random() * FRAMES.length)];
  return { name, avatar, frame };
}

module.exports = { pick };
