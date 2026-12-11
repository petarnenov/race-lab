using UnityEngine;

namespace RaceLab.Snake.Board
{
    // The keys of the 2D page: arrows or WASD steer, and Space or Enter does what the Start / Restart button does.
    public static class Controls
    {
        public const string RefusedNotice = "The game server refused the request";
        public const string UnreachableNotice = "Could not reach the game server";

        private const int HttpOk = 200;
        private const int HttpConflict = 409;

        public static string DirectionPressed()
        {
            if (Input.GetKeyDown(KeyCode.UpArrow) || Input.GetKeyDown(KeyCode.W)) return "up";
            if (Input.GetKeyDown(KeyCode.DownArrow) || Input.GetKeyDown(KeyCode.S)) return "down";
            if (Input.GetKeyDown(KeyCode.LeftArrow) || Input.GetKeyDown(KeyCode.A)) return "left";
            if (Input.GetKeyDown(KeyCode.RightArrow) || Input.GetKeyDown(KeyCode.D)) return "right";
            return null;
        }

        public static bool StartPressed() =>
            Input.GetKeyDown(KeyCode.Space) || Input.GetKeyDown(KeyCode.Return) || Input.GetKeyDown(KeyCode.KeypadEnter);

        public static string DirectionBody(string direction) => "{\"direction\":\"" + direction + "\"}";

        // Null when the answer needs no notice: success, or a 409 that the 2D page also leaves unannounced.
        public static string NoticeFor(int status)
        {
            if (status == HttpOk || status == HttpConflict) return null;
            return status == 0 ? UnreachableNotice : RefusedNotice;
        }
    }
}
