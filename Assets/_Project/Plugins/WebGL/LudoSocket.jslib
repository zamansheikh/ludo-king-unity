// Minimal WebSocket wrapper for the WebGL build. C# polls for events each
// frame (LudoSocketPoll) instead of receiving callbacks, which keeps the
// marshalling to plain strings.
mergeInto(LibraryManager.library, {
  $LudoSockets: { next: 1, map: {} },

  LudoSocketOpen__deps: ['$LudoSockets'],
  LudoSocketOpen: function (urlPtr) {
    var url = UTF8ToString(urlPtr);
    var id = LudoSockets.next++;
    var entry = { ws: null, queue: [], state: 0 };
    LudoSockets.map[id] = entry;
    try {
      var ws = new WebSocket(url);
      entry.ws = ws;
      ws.onopen = function () { entry.state = 1; entry.queue.push('o:'); };
      ws.onmessage = function (e) { if (typeof e.data === 'string') entry.queue.push('m:' + e.data); };
      ws.onerror = function () { entry.queue.push('e:socket error'); };
      ws.onclose = function (e) { entry.state = 3; entry.queue.push('c:' + (e.code || 0)); };
    } catch (err) {
      entry.state = 3;
      entry.queue.push('c:1006');
    }
    return id;
  },

  LudoSocketSend__deps: ['$LudoSockets'],
  LudoSocketSend: function (id, textPtr) {
    var entry = LudoSockets.map[id];
    if (!entry || !entry.ws || entry.ws.readyState !== 1) return 0;
    entry.ws.send(UTF8ToString(textPtr));
    return 1;
  },

  LudoSocketPoll__deps: ['$LudoSockets'],
  LudoSocketPoll: function (id) {
    var entry = LudoSockets.map[id];
    if (!entry || entry.queue.length === 0) return 0;
    var value = entry.queue.shift();
    var size = lengthBytesUTF8(value) + 1;
    var buffer = _malloc(size);
    stringToUTF8(value, buffer, size);
    return buffer;
  },

  LudoSocketClose__deps: ['$LudoSockets'],
  LudoSocketClose: function (id) {
    var entry = LudoSockets.map[id];
    if (!entry) return;
    try { if (entry.ws) entry.ws.close(); } catch (e) {}
    delete LudoSockets.map[id];
  },
});
