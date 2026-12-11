mergeInto(LibraryManager.library, {
  // Inside the page the board streams only while the page says its tab is shown: it asks with a
  // race-lab:board-ready message and is told with race-lab:board-stream ones. On its own it streams at once.
  ChessBridge_Connect: function (receiverPointer) {
    var receiver = UTF8ToString(receiverPointer);
    var source = null;
    function open() {
      if (source !== null) return;
      source = new EventSource('/api/chess/events');
      source.addEventListener('chess', function (event) {
        SendMessage(receiver, 'OnChessState', event.data);
      });
      source.addEventListener('open', function () {
        SendMessage(receiver, 'OnConnection', 'open');
      });
      source.addEventListener('error', function () {
        SendMessage(receiver, 'OnConnection', 'error');
      });
    }
    function close() {
      if (source === null) return;
      source.close();
      source = null;
    }
    if (window.parent === window) {
      open();
      return;
    }
    window.addEventListener('message', function (event) {
      if (event.origin !== window.location.origin || event.source !== window.parent || !event.data) return;
      if (event.data.type === 'race-lab:board-stream') {
        if (event.data.open) open();
        else close();
      }
    });
    window.parent.postMessage({ type: 'race-lab:board-ready' }, window.location.origin);
  },

  ChessBridge_Post: function (receiverPointer, pathPointer, bodyPointer) {
    var receiver = UTF8ToString(receiverPointer);
    var path = UTF8ToString(pathPointer);
    var body = UTF8ToString(bodyPointer);
    fetch(path, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: body })
      .then(function (response) {
        return response.text().then(function (text) {
          SendMessage(receiver, 'OnPostAnswer', response.status + ' ' + text);
        });
      })
      .catch(function () {
        SendMessage(receiver, 'OnPostAnswer', '0 {"error":"unreachable"}');
      });
  },
});
