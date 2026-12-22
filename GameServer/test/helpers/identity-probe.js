'use strict';

// Loads src/identity.js in a fresh process so JWT_* environment settings apply.
// Input (argv[2]): JSON { tokens: { name: token }, devices: [deviceId] }.
// Output: JSON { verifies, ids: { name: id|null }, devices: [id in input order] }.
const identity = require('../../src/identity');

const input = JSON.parse(process.argv[2]);
const ids = {};
for (const [name, token] of Object.entries(input.tokens)) {
  const id = identity.idFromToken(token);
  ids[name] = id === undefined ? 'undefined' : id;
}
const devices = input.devices.map((device) => identity.idFromDevice(device));
process.stdout.write(JSON.stringify({ verifies: identity.verifies, ids, devices }));
