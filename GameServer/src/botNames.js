'use strict';

// Display names and art for bots that fill empty seats.
const NAMES = [
  'Rani', 'Arjun', 'Meera', 'Kabir', 'Zara', 'Ishaan', 'Leela', 'Rohan', 'Anaya', 'Vikram',
  'Sana', 'Aarav', 'Noor', 'Dev', 'Kiara', 'Raj', 'Tara', 'Omar', 'Priya', 'Farhan',
];
const FRAMES = ['frame_gold', 'frame_ruby', 'frame_emerald', 'frame_sapphire', 'frame_amethyst', 'frame_ivory'];

function pick() {
  const name = NAMES[Math.floor(Math.random() * NAMES.length)];
  const avatar = 1 + Math.floor(Math.random() * 24);
  const frame = FRAMES[Math.floor(Math.random() * FRAMES.length)];
  return { name, avatar, frame };
}

module.exports = { pick };
