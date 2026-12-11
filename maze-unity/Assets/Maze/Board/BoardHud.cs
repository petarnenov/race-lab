using UnityEngine;

namespace RaceLab.Maze.Board
{
    // The texts over the 3D view: score and max score, lives and level, the status line, a big title while
    // the game waits, pauses or is over, the key help, and the notice of a refused or failed request.
    public sealed class BoardHud : MonoBehaviour
    {
        private const float NoticeSeconds = 4f;
        private const string KeyHelp = "Arrows / WASD steer   ·   Space / Enter: new game";

        private static readonly Color ScoreColor = new Color(1f, 0.85f, 0.4f);
        private static readonly Color BestColor = new Color(1f, 0.7f, 0.45f);
        private static readonly Color InfoColor = new Color(0.65f, 0.85f, 1f);
        private static readonly Color TitleColor = new Color(0.55f, 0.95f, 1f);
        private static readonly Color OverColor = new Color(1f, 0.35f, 0.4f);
        private static readonly Color NoticeColor = new Color(1f, 0.62f, 0.54f);

        private BoardModel model;
        private Font font;
        private GUIStyle small;
        private GUIStyle big;
        private string notice;
        private float noticeAt;

        public void Build(BoardModel boardModel)
        {
            model = boardModel;
            font = Resources.Load<Font>("DejaVuSans");
        }

        public void ShowNotice(string text)
        {
            notice = text;
            noticeAt = Time.time;
        }

        private void OnGUI()
        {
            if (model == null) return;
            EnsureStyles();
            var width = Screen.width;
            var height = Screen.height;
            var unit = height / 28f;
            small.fontSize = Mathf.RoundToInt(unit);
            big.fontSize = Mathf.RoundToInt(unit * 2.4f);

            var line = new Vector2(width * 0.4f, unit * 1.6f);
            Glow(new Rect(new Vector2(unit, unit * 0.6f), line), model.ScoreText, small, TextAnchor.UpperLeft, ScoreColor);
            Glow(new Rect(new Vector2(width * 0.6f - unit, unit * 0.6f), line), model.BestText, small, TextAnchor.UpperRight, BestColor);
            Glow(new Rect(new Vector2(unit, unit * 2f), line), model.LivesText, small, TextAnchor.UpperLeft, InfoColor);
            Glow(new Rect(new Vector2(width * 0.6f - unit, unit * 2f), line), model.LevelText, small, TextAnchor.UpperRight, InfoColor);
            Glow(new Rect(0, unit * 0.6f, width, unit * 1.6f), model.StatusText, small, TextAnchor.UpperCenter, Color.white);

            ShowTitle(width, height, unit);
            if (notice != null && Time.time - noticeAt < NoticeSeconds)
            {
                Glow(new Rect(0, height - unit * 2.4f, width, unit * 1.6f), notice, small, TextAnchor.MiddleCenter, NoticeColor);
            }
        }

        private void ShowTitle(float width, float height, float unit)
        {
            if (model.StatusText == BoardModel.RunningText) return;
            var color = model.Status == GameStatus.Over ? OverColor : TitleColor;
            Glow(new Rect(0, height * 0.38f, width, unit * 3.4f), model.StatusText, big, TextAnchor.MiddleCenter, color);
            if (Controls.CanStart(model.Status) && model.Connected)
            {
                Glow(new Rect(0, height * 0.38f + unit * 3.5f, width, unit * 1.6f), KeyHelp, small, TextAnchor.MiddleCenter, InfoColor);
            }
        }

        private void EnsureStyles()
        {
            if (small != null) return;
            small = new GUIStyle { font = font, fontStyle = FontStyle.Bold };
            big = new GUIStyle { font = font, fontStyle = FontStyle.Bold };
        }

        // Text with a soft dark halo so it reads over the bright scene.
        private static void Glow(Rect rect, string text, GUIStyle style, TextAnchor anchor, Color color)
        {
            style.alignment = anchor;
            style.normal.textColor = new Color(0f, 0f, 0f, 0.55f);
            var spread = Mathf.Max(1f, style.fontSize / 14f);
            foreach (var offset in new[] { new Vector2(spread, spread), new Vector2(-spread, spread), new Vector2(spread, -spread), new Vector2(-spread, -spread) })
            {
                GUI.Label(new Rect(rect.position + offset, rect.size), text, style);
            }
            style.normal.textColor = color;
            GUI.Label(rect, text, style);
        }
    }
}
