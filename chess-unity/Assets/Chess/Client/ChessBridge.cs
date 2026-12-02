using System.Runtime.InteropServices;
using UnityEngine;

namespace RaceLab.Chess.Client
{
    // The page side of the client: the event stream and POST requests go through the browser.
    // Answers come back as SendMessage calls on the receiver object: OnChessState, OnConnection and
    // OnPostAnswer ("<status> <json>"). Outside a WebGL player nothing is sent.
    public static class ChessBridge
    {
#if UNITY_WEBGL && !UNITY_EDITOR
        [DllImport("__Internal")]
        private static extern void ChessBridge_Connect(string receiver);

        [DllImport("__Internal")]
        private static extern void ChessBridge_Post(string receiver, string path, string body);

        public static void Connect(string receiver) => ChessBridge_Connect(receiver);

        public static void Post(string receiver, string path, string body) => ChessBridge_Post(receiver, path, body);
#else
        public static void Connect(string receiver) =>
            Debug.LogWarning("The chess board needs the WebGL player to reach the server");

        public static void Post(string receiver, string path, string body) =>
            Debug.LogWarning($"Not sent outside WebGL: POST {path} {body}");
#endif
    }
}
