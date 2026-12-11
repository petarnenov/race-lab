mergeInto(LibraryManager.library, {
  SnakeBridge_Connect: function (receiverPointer) {
    var receiver = UTF8ToString(receiverPointer);
    var source = new EventSource('/api/events');
    source.addEventListener('snake', function (event) {
      SendMessage(receiver, 'OnSnake', event.data);
    });
    source.addEventListener('mouse', function (event) {
      SendMessage(receiver, 'OnMouse', event.data);
    });
    source.addEventListener('open', function () {
      SendMessage(receiver, 'OnConnection', 'open');
    });
    source.addEventListener('error', function () {
      SendMessage(receiver, 'OnConnection', 'error');
    });
  },

  SnakeBridge_Post: function (receiverPointer, pathPointer, bodyPointer) {
    var receiver = UTF8ToString(receiverPointer);
    var path = UTF8ToString(pathPointer);
    var body = UTF8ToString(bodyPointer);
    fetch(path, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: body })
      .then(function (response) {
        SendMessage(receiver, 'OnPostAnswer', String(response.status));
      })
      .catch(function () {
        SendMessage(receiver, 'OnPostAnswer', '0');
      });
  },
});
