'use strict';

// Runs the real game server with its match timers scaled down, for the online tests.
// Environment: PORT, DATA_FILE, QUEUE_FILL_MS, ABANDON_MS, TIMER_SCALE (default 0.1).
const { scaleTimers } = require('./fast-timers');

scaleTimers(Number(process.env.TIMER_SCALE || 0.1));
require('../../src/server.js');
