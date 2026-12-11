using System.Collections.Generic;
using UnityEngine;

namespace RaceLab.Maze.Board
{
    // The keys of the page: arrows or WASD steer, and Space or Enter starts a new game when none runs.
    public static class Controls
    {
        public const string RefusedNotice = "The game server refused the request";
        public const string UnreachableNotice = "Could not reach the game server";

        private const int HttpOk = 200;
        private const int HttpConflict = 409;

        private static readonly Dictionary<KeyCode, string> Directions = new Dictionary<KeyCode, string>
        {
            { KeyCode.UpArrow, "up" },
            { KeyCode.W, "up" },
            { KeyCode.DownArrow, "down" },
            { KeyCode.S, "down" },
            { KeyCode.LeftArrow, "left" },
            { KeyCode.A, "left" },
            { KeyCode.RightArrow, "right" },
            { KeyCode.D, "right" },
        };

        private static readonly KeyCode[] StartKeys = { KeyCode.Space, KeyCode.Return, KeyCode.KeypadEnter };

        public static string DirectionFor(KeyCode key) => Directions.TryGetValue(key, out var direction) ? direction : null;

        public static string DirectionPressed()
        {
            foreach (var key in Directions.Keys)
            {
                if (Input.GetKeyDown(key)) return Directions[key];
            }
            return null;
        }

        public static bool StartPressed()
        {
            foreach (var key in StartKeys)
            {
                if (Input.GetKeyDown(key)) return true;
            }
            return false;
        }

        public static bool CanStart(GameStatus? status) => status == GameStatus.Ready || status == GameStatus.Over;

        public static string DirectionBody(string direction) => "{\"direction\":\"" + direction + "\"}";

        // Null when the answer needs no notice: success, or a 409 (no game running) that the page also leaves unannounced.
        public static string NoticeFor(int status)
        {
            if (status == HttpOk || status == HttpConflict) return null;
            return status == 0 ? UnreachableNotice : RefusedNotice;
        }
    }
}
