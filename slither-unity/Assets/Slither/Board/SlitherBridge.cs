using System.Runtime.InteropServices;

namespace RaceLab.Slither.Board
{
    // The browser side of the board: the event stream of the arena, the player the page plays as and the
    // steering requests. Outside a WebGL player there is no browser, so the calls do nothing.
    public static class SlitherBridge
    {
#if UNITY_WEBGL && !UNITY_EDITOR
        [DllImport("__Internal")]
        private static extern void SlitherBridge_Connect(string receiver);

        [DllImport("__Internal")]
        private static extern void SlitherBridge_Steer(string receiver, string body);

        public static void Connect(string receiver) => SlitherBridge_Connect(receiver);

        public static void Steer(string receiver, string body) => SlitherBridge_Steer(receiver, body);
#else
        public static void Connect(string receiver) { }

        public static void Steer(string receiver, string body) { }
#endif
    }
}
