// WebGL <-> Flutter WebView bridge.
//
// 1. Reads the launch query params (token / api / ws) the Flutter host appends
//    to the page URL.
// 2. Posts `{ type, ... }` JSON to the host through the `ZimoGameBridge`
//    JavaScript channel (close the sheet, open the wallet, share a room code).
mergeInto(LibraryManager.library, {
  ZimoGetUrlParam: function (namePtr) {
    var name = UTF8ToString(namePtr);
    var value = '';
    try {
      value = new URLSearchParams(window.location.search).get(name) || '';
    } catch (e) {
      value = '';
    }
    var size = lengthBytesUTF8(value) + 1;
    var buffer = _malloc(size);
    stringToUTF8(value, buffer, size);
    return buffer;
  },

  ZimoGetPageOrigin: function () {
    var value = '';
    try { value = window.location.origin || ''; } catch (e) { value = ''; }
    var size = lengthBytesUTF8(value) + 1;
    var buffer = _malloc(size);
    stringToUTF8(value, buffer, size);
    return buffer;
  },

  ZimoPostMessage: function (jsonPtr) {
    try {
      var json = UTF8ToString(jsonPtr);
      if (window.ZimoGameBridge && window.ZimoGameBridge.postMessage) {
        window.ZimoGameBridge.postMessage(json);
      } else if (window.parent && window.parent !== window) {
        window.parent.postMessage(json, '*');
      }
    } catch (e) {
      // Not embedded: ignore.
    }
  },

  ZimoCopyToClipboard: function (textPtr) {
    try {
      var text = UTF8ToString(textPtr);
      if (navigator.clipboard && navigator.clipboard.writeText) navigator.clipboard.writeText(text);
    } catch (e) {}
  },

  ZimoVibrate: function (ms) {
    try { if (navigator.vibrate) navigator.vibrate(ms); } catch (e) {}
  },
});
