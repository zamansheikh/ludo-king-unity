'use strict';

// Scales every setTimeout delay in the current process by `factor`. Only test
// launchers load this, before requiring src/, so the game's animation, turn and
// queue timers run quickly. The game code itself is not modified.
function scaleTimers(factor) {
  const original = global.setTimeout;
  global.setTimeout = function scaledSetTimeout(fn, ms, ...args) {
    const delay = typeof ms === 'number' ? Math.max(0, ms * factor) : ms;
    return original.call(this, fn, delay, ...args);
  };
  return () => { global.setTimeout = original; };
}

module.exports = { scaleTimers };
