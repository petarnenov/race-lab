using System.Collections.Generic;
using System.Linq;
using UnityEngine;

namespace RaceLab.Slither.Board
{
    // The texts over the arena: the names over the heads, the live leaderboard, the player's own length,
    // what the player can do now, and the help line.
    public sealed class ArenaHud : MonoBehaviour
    {
        private const int LeaderboardSize = 10;
        private const float GameOverSeconds = 3.5f;
        private const string Help = "Mouse steers  ·  hold mouse button or Space to boost  ·  wheel zooms  ·  F: full screen";

        private Font font;
        private GUIStyle style;
        private WorldFrame frame;
        private SnakeState own;
        private bool connected;
        private bool hasPlayer;
        private readonly Dictionary<string, Vector3> heads = new Dictionary<string, Vector3>();
        private int gameOverScore;
        private float gameOverAt = float.NegativeInfinity;

        public void Build() => font = Resources.Load<Font>("DejaVuSans");

        public void Show(WorldFrame latest, SnakeState ownSnake, bool playerKnown, bool isConnected)
        {
            frame = latest;
            own = ownSnake;
            hasPlayer = playerKnown;
            connected = isConnected;
        }

        public void PlaceName(string id, Vector3 head) => heads[id] = head;

        public void ClearNames() => heads.Clear();

        public void ShowGameOver(int score)
        {
            gameOverScore = score;
            gameOverAt = Time.time;
        }

        private void OnGUI()
        {
            style ??= new GUIStyle { font = font, fontStyle = FontStyle.Bold };
            var unit = Screen.height / 30f;
            style.fontSize = Mathf.RoundToInt(unit);
            if (frame != null)
            {
                DrawNames(unit);
                DrawLeaderboard(unit);
            }
            if (own != null) Label(new Rect(unit, Screen.height - unit * 2.6f, Screen.width, unit * 1.4f), $"Your length: {own.Score}", TextAnchor.UpperLeft, Palette.Hue(own.Hue));
            var message = Message();
            if (message != null)
            {
                style.fontSize = Mathf.RoundToInt(unit * 1.5f);
                Label(new Rect(0, Screen.height * 0.4f, Screen.width, unit * 2f), message, TextAnchor.MiddleCenter, new Color(0.7f, 0.95f, 1f));
                style.fontSize = Mathf.RoundToInt(unit);
            }
            style.fontSize = Mathf.RoundToInt(unit * 0.8f);
            Label(new Rect(0, Screen.height - unit * 1.3f, Screen.width - unit, unit), Help, TextAnchor.UpperRight, new Color(0.75f, 0.8f, 0.95f));
        }

        private string Message()
        {
            if (!connected) return "Connecting to the arena…";
            if (Time.time - gameOverAt < GameOverSeconds) return $"Game over: {gameOverScore} points";
            if (own != null) return null;
            return hasPlayer ? "Press Play on the page to enter the arena" : "Watching the arena: enter a name and press Play";
        }

        private void DrawNames(float unit)
        {
            var camera = Camera.main;
            foreach (var snake in frame.Snakes)
            {
                if (!heads.TryGetValue(snake.Id, out var head)) continue;
                var screen = camera.WorldToScreenPoint(head + Vector3.up * (snake.Width * 3f + 0.6f));
                if (screen.z <= 0f) continue;
                var label = snake.DrivenByJev ? $"{snake.Name} · Jev" : snake.Name;
                Label(new Rect(screen.x - 150f, Screen.height - screen.y - unit, 300f, unit * 1.3f), label, TextAnchor.MiddleCenter, Color.white);
            }
        }

        private void DrawLeaderboard(float unit)
        {
            var rows = frame.Snakes.OrderByDescending(snake => snake.Score).Take(LeaderboardSize).ToList();
            var x = Screen.width - unit * 11f;
            Label(new Rect(x, unit * 0.5f, unit * 10.5f, unit * 1.3f), "Leaderboard", TextAnchor.UpperLeft, new Color(1f, 0.85f, 0.45f));
            for (var index = 0; index < rows.Count; index++)
            {
                var snake = rows[index];
                var y = unit * (1.8f + index * 1.15f);
                var color = own != null && snake.Id == own.Id ? Color.white : new Color(0.78f, 0.82f, 0.9f);
                var name = snake.DrivenByJev ? $"{snake.Name} (Jev)" : snake.Name;
                Label(new Rect(x, y, unit * 8f, unit * 1.2f), $"{index + 1}. {name}", TextAnchor.UpperLeft, color);
                Label(new Rect(x, y, unit * 10.5f, unit * 1.2f), snake.Score.ToString(), TextAnchor.UpperRight, color);
            }
        }

        // Text with a dark halo so it reads over the bright arena.
        private void Label(Rect rect, string text, TextAnchor anchor, Color color)
        {
            style.alignment = anchor;
            style.normal.textColor = new Color(0f, 0f, 0f, 0.6f);
            GUI.Label(new Rect(rect.x + 1.5f, rect.y + 1.5f, rect.width, rect.height), text, style);
            style.normal.textColor = color;
            GUI.Label(rect, text, style);
        }
    }
}
