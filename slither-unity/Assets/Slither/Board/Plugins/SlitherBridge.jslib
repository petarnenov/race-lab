mergeInto(LibraryManager.library, {
  // Streams the arena to the receiver and listens for the player the page around the board plays as.
  SlitherBridge_Connect: function (receiverPointer) {
    var receiver = UTF8ToString(receiverPointer);
    var source = new EventSource('/api/slither/events');
    source.addEventListener('world', function (event) {
      SendMessage(receiver, 'OnWorld', event.data);
    });
    source.addEventListener('slither-reset', function () {
      SendMessage(receiver, 'OnArenaReset', '');
    });
    source.addEventListener('open', function () {
      SendMessage(receiver, 'OnConnection', 'open');
    });
    source.addEventListener('error', function () {
      SendMessage(receiver, 'OnConnection', 'error');
    });
    window.addEventListener('message', function (event) {
      if (event.origin !== window.location.origin || !event.data || event.data.type !== 'slither-player') return;
      SendMessage(receiver, 'OnPlayer', JSON.stringify(event.data));
    });
    if (window.parent !== window) window.parent.postMessage({ type: 'slither-board-ready' }, window.location.origin);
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
