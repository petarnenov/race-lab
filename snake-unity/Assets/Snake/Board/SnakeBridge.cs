using System.Runtime.InteropServices;
using UnityEngine;

namespace RaceLab.Snake.Board
{
    // The page side of the board: the event stream of the snake game and its POST requests go through
    // the browser. Answers come back as SendMessage calls on the receiver object: OnSnake and OnMouse
    // (the frame JSON), OnConnection ("open" or "error") and OnPostAnswer (the HTTP status, 0 when the
    // server was unreachable). Outside a WebGL player nothing is sent.
    public static class SnakeBridge
    {
#if UNITY_WEBGL && !UNITY_EDITOR
        [DllImport("__Internal")]
        private static extern void SnakeBridge_Connect(string receiver);

        [DllImport("__Internal")]
        private static extern void SnakeBridge_Post(string receiver, string path, string body);

        public static void Connect(string receiver) => SnakeBridge_Connect(receiver);

        public static void Post(string receiver, string path, string body) => SnakeBridge_Post(receiver, path, body);
#else
        public static void Connect(string receiver) =>
            Debug.LogWarning("The snake board needs the WebGL player to reach the game server");

        public static void Post(string receiver, string path, string body) =>
            Debug.LogWarning($"Not sent outside WebGL: POST {path} {body}");
#endif
    }
}
