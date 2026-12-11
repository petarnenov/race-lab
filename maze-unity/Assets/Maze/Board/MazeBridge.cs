using System.Runtime.InteropServices;
using UnityEngine;

namespace RaceLab.Maze.Board
{
    // The page side of the board: the event stream of the maze game and its POST requests go through
    // the browser. Answers come back as SendMessage calls on the receiver object: OnLayout and OnState
    // (the frame JSON), OnConnection ("open" or "error") and OnPostAnswer (the HTTP status, 0 when the
    // server was unreachable). Outside a WebGL player nothing is sent.
    public static class MazeBridge
    {
#if UNITY_WEBGL && !UNITY_EDITOR
        [DllImport("__Internal")]
        private static extern void MazeBridge_Connect(string receiver);

        [DllImport("__Internal")]
        private static extern void MazeBridge_Post(string receiver, string path, string body);

        public static void Connect(string receiver) => MazeBridge_Connect(receiver);

        public static void Post(string receiver, string path, string body) => MazeBridge_Post(receiver, path, body);
#else
        public static void Connect(string receiver) =>
            Debug.LogWarning("The maze board needs the WebGL player to reach the game server");

        public static void Post(string receiver, string path, string body) =>
            Debug.LogWarning($"Not sent outside WebGL: POST {path} {body}");
#endif
    }
}
