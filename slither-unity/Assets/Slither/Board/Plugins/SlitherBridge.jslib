mergeInto(LibraryManager.library, {
  // Streams the arena to the receiver and listens for the player the page around the board plays as.
  // Inside the page the board streams only while the page says its tab is shown: it asks with a
  // race-lab:board-ready message and is told with race-lab:board-stream ones. On its own it streams at once.
  SlitherBridge_Connect: function (receiverPointer) {
    var receiver = UTF8ToString(receiverPointer);
    var source = null;
    function open() {
      if (source !== null) return;
      source = new EventSource('/api/slither/events');
      source.addEventListener('world', function (event) {
        SendMessage(receiver, 'OnWorld', event.data);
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
      if (event.data.type === 'slither-player') SendMessage(receiver, 'OnPlayer', JSON.stringify(event.data));
    });
    window.parent.postMessage({ type: 'race-lab:board-ready' }, window.location.origin);
  },

  SlitherBridge_Steer: function (receiverPointer, bodyPointer) {
    var receiver = UTF8ToString(receiverPointer);
    var body = UTF8ToString(bodyPointer);
    fetch('/api/slither/steer', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: body })
      .then(function (response) {
        SendMessage(receiver, 'OnSteerAnswer', String(response.status));
      })
      .catch(function () {
        SendMessage(receiver, 'OnSteerAnswer', '0');
      });
  },
});
