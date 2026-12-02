mergeInto(LibraryManager.library, {
  ChessBridge_Connect: function (receiverPointer) {
    var receiver = UTF8ToString(receiverPointer);
    var source = new EventSource('/api/chess/events');
    source.addEventListener('chess', function (event) {
      SendMessage(receiver, 'OnChessState', event.data);
    });
    source.addEventListener('open', function () {
      SendMessage(receiver, 'OnConnection', 'open');
    });
    source.addEventListener('error', function () {
      SendMessage(receiver, 'OnConnection', 'error');
    });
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
