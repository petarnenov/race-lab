using UnityEngine;

namespace RaceLab.Snake.Board
{
    // The texts over the 3D view: score and max score, the status line of the 2D page, a big title while
    // the game waits or is over, the key help, and the notice of a refused or failed request.
    public sealed class BoardHud : MonoBehaviour
    {
        private const float NoticeSeconds = 4f;
        private const string KeyHelp = "Arrows / WASD steer   ·   Space / Enter: Start / Restart";
        private const string ViewHelp = "Wheel / + − zoom   ·   drag: turn   ·   C: chase cam   ·   R: reset view";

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
            big.fontSize = Mathf.RoundToInt(unit * 2.6f);

            Glow(new Rect(unit, unit * 0.6f, width * 0.4f, unit * 1.6f), model.ScoreText, small, TextAnchor.UpperLeft, new Color(0.6f, 1f, 0.65f));
            Glow(new Rect(width * 0.6f - unit, unit * 0.6f, width * 0.4f, unit * 1.6f), model.BestText, small, TextAnchor.UpperRight, new Color(1f, 0.8f, 0.45f));
            Glow(new Rect(0, unit * 0.6f, width, unit * 1.6f), model.StatusText, small, TextAnchor.UpperCenter, Color.white);

            var title = TitleText();
            if (title != null)
            {
                var color = model.Status == GameStatus.Over ? new Color(1f, 0.35f, 0.4f) : new Color(0.55f, 0.95f, 1f);
                Glow(new Rect(0, height * 0.36f, width, unit * 3.5f), title, big, TextAnchor.MiddleCenter, color);
                Glow(new Rect(0, height * 0.36f + unit * 3.6f, width, unit * 1.6f), KeyHelp, small, TextAnchor.MiddleCenter, new Color(0.8f, 0.85f, 1f));
                Glow(new Rect(0, height * 0.36f + unit * 5.2f, width, unit * 1.6f), ViewHelp, small, TextAnchor.MiddleCenter, new Color(0.7f, 0.75f, 0.95f));
            }
            if (notice != null && Time.time - noticeAt < NoticeSeconds)
            {
                Glow(new Rect(0, height - unit * 2.4f, width, unit * 1.6f), notice, small, TextAnchor.MiddleCenter, new Color(1f, 0.62f, 0.54f));
            }
        }

        private string TitleText()
        {
            if (!model.Connected) return model.StatusText;
            if (model.Status == GameStatus.Ready) return "Press Start to play";
            return model.Status == GameStatus.Over ? "GAME OVER" : null;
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
