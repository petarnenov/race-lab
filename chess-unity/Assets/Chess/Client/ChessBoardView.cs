using System.Collections.Generic;
using System.Text;
using UnityEngine;

namespace RaceLab.Chess.Client
{
    // Draws the board from the "chess" events and sends the moves of the person at the page.
    // The server holds the game and checks every move; the board only offers what legalMoves lists.
    public sealed class ChessBoardView : MonoBehaviour
    {
        private const float DesignWidth = 760f;
        private const float DesignHeight = 560f;
        private const float SquareSize = 60f;
        private const float BoardLeft = 30f;
        private const float BoardTop = 30f;
        private const float PanelLeft = 540f;
        private const float PanelWidth = 205f;
        private const string Files = "abcdefgh";

        private static readonly Color LightSquare = new Color32(0xEE, 0xEE, 0xD2, 0xFF);
        private static readonly Color DarkSquare = new Color32(0x76, 0x96, 0x56, 0xFF);
        private static readonly Color LastMoveTint = new Color32(0xF6, 0xF6, 0x69, 0x90);
        private static readonly Color SelectedTint = new Color32(0x3D, 0x8B, 0xFD, 0x90);
        private static readonly Color CheckTint = new Color32(0xE0, 0x48, 0x48, 0xB0);
        private static readonly Color TargetDot = new Color32(0x10, 0x15, 0x1C, 0x70);
        private static readonly Color Background = new Color32(0x10, 0x15, 0x1C, 0xFF);
        private static readonly Color WhitePieceFill = new Color32(0xFA, 0xFA, 0xFA, 0xFF);
        private static readonly Color WhitePieceEdge = new Color32(0x10, 0x10, 0x10, 0xFF);
        private static readonly Color BlackPieceFill = new Color32(0x1A, 0x1A, 0x1A, 0xFF);
        private static readonly Color BlackPieceEdge = new Color32(0xD0, 0xD0, 0xD0, 0xFF);
        private const float PieceEdgeWidth = 1.5f;

        private ChessStateDto state;
        private bool connected;
        private string notice = "";
        private string selected;
        private List<LegalMoveDto> promotionChoices;
        private bool flipped;
        private Vector2 historyScroll;
        private Texture2D pixel;
        private GUIStyle pieceStyle;
        private GUIStyle labelStyle;
        private GUIStyle noticeStyle;
        private GUIStyle coordinateStyle;

        private void Start()
        {
            pixel = Texture2D.whiteTexture;
            ChessBridge.Connect(gameObject.name);
        }

        // Called by the page bridge with the JSON of a "chess" event.
        public void OnChessState(string json)
        {
            state = JsonUtility.FromJson<ChessStateDto>(json);
            selected = null;
            promotionChoices = null;
        }

        public void OnConnection(string status)
        {
            connected = status == "open";
        }

        public void OnPostAnswer(string answer)
        {
            int space = answer.IndexOf(' ');
            string status = space < 0 ? answer : answer.Substring(0, space);
            if (status == "200")
            {
                notice = "";
                return;
            }
            string body = space < 0 ? "" : answer.Substring(space + 1);
            string error = TryReadError(body);
            notice = error == null ? $"Refused ({status})" : $"Refused: {error}";
        }

        private static string TryReadError(string body)
        {
            try
            {
                return JsonUtility.FromJson<ErrorDto>(body)?.error;
            }
            catch (System.ArgumentException)
            {
                return null;
            }
        }

        private void OnGUI()
        {
            EnsureStyles();
            float scale = Mathf.Min(Screen.width / DesignWidth, Screen.height / DesignHeight);
            GUI.matrix = Matrix4x4.TRS(Vector3.zero, Quaternion.identity, new Vector3(scale, scale, 1f));
            Fill(new Rect(0, 0, DesignWidth, DesignHeight), Background);
            if (state == null || state.board == null || state.board.Length != 8)
            {
                GUI.Label(new Rect(BoardLeft, BoardTop, 480, 30), connected ? "Waiting for the game…" : "Connecting…", labelStyle);
                return;
            }
            DrawBoard();
            DrawPanel();
            if (promotionChoices != null) DrawPromotionPicker();
        }

        private void EnsureStyles()
        {
            if (pieceStyle != null) return;
            Font font = Resources.Load<Font>("DejaVuSans");
            pieceStyle = new GUIStyle(GUI.skin.label) { font = font, fontSize = 46, alignment = TextAnchor.MiddleCenter };
            pieceStyle.normal.textColor = Color.white;
            labelStyle = new GUIStyle(GUI.skin.label) { fontSize = 15, wordWrap = true };
            labelStyle.normal.textColor = new Color32(0xE6, 0xED, 0xF3, 0xFF);
            noticeStyle = new GUIStyle(labelStyle);
            noticeStyle.normal.textColor = new Color32(0xFF, 0x9D, 0x8A, 0xFF);
            coordinateStyle = new GUIStyle(labelStyle) { fontSize = 13, alignment = TextAnchor.MiddleCenter, wordWrap = false };
        }

        private void DrawBoard()
        {
            for (int row = 0; row < 8; row++)
            {
                for (int column = 0; column < 8; column++)
                {
                    DrawSquare(SquareAt(row, column), SquareRect(row, column));
                }
            }
            DrawCoordinates();
            HandleBoardClick();
        }

        private void DrawSquare(string square, Rect rect)
        {
            int file = square[0] - 'a';
            int rank = square[1] - '1';
            Fill(rect, (file + rank) % 2 == 1 ? LightSquare : DarkSquare);
            if (IsPartOfLastMove(square)) Fill(rect, LastMoveTint);
            if (square == selected) Fill(rect, SelectedTint);
            char piece = PieceOn(square);
            if (state.inCheck && piece == (state.turn == "white" ? 'K' : 'k')) Fill(rect, CheckTint);
            if (piece != '.') DrawPiece(piece, rect);
            if (selected != null && MovesBetween(selected, square).Count > 0) DrawTargetDot(rect);
        }

        // The solid glyph is drawn eight times, shifted, in the edge colour, then once in the fill colour.
        private void DrawPiece(char piece, Rect rect)
        {
            bool white = char.IsUpper(piece);
            string glyph = ((char)(0x265A + "kqrbnp".IndexOf(char.ToLowerInvariant(piece)))).ToString();
            Color previous = GUI.color;
            GUI.color = white ? WhitePieceEdge : BlackPieceEdge;
            for (int dx = -1; dx <= 1; dx++)
            {
                for (int dy = -1; dy <= 1; dy++)
                {
                    if (dx == 0 && dy == 0) continue;
                    GUI.Label(new Rect(rect.x + dx * PieceEdgeWidth, rect.y + dy * PieceEdgeWidth, rect.width, rect.height), glyph, pieceStyle);
                }
            }
            GUI.color = white ? WhitePieceFill : BlackPieceFill;
            GUI.Label(rect, glyph, pieceStyle);
            GUI.color = previous;
        }

        private void DrawTargetDot(Rect rect)
        {
            float size = SquareSize * 0.3f;
            Fill(new Rect(rect.center.x - size / 2, rect.center.y - size / 2, size, size), TargetDot);
        }

        private void DrawCoordinates()
        {
            for (int i = 0; i < 8; i++)
            {
                string file = SquareAt(7, i).Substring(0, 1);
                string rank = SquareAt(i, 0).Substring(1, 1);
                GUI.Label(new Rect(BoardLeft + i * SquareSize, BoardTop + 8 * SquareSize, SquareSize, 22), file, coordinateStyle);
                GUI.Label(new Rect(BoardLeft - 22, BoardTop + i * SquareSize, 22, SquareSize), rank, coordinateStyle);
            }
        }

        private void HandleBoardClick()
        {
            Event current = Event.current;
            if (current.type != EventType.MouseDown || current.button != 0 || promotionChoices != null) return;
            Vector2 point = current.mousePosition - new Vector2(BoardLeft, BoardTop);
            int column = Mathf.FloorToInt(point.x / SquareSize);
            int row = Mathf.FloorToInt(point.y / SquareSize);
            if (column < 0 || column > 7 || row < 0 || row > 7) return;
            current.Use();
            if (state.IsActive) ClickSquare(SquareAt(row, column));
        }

        private void ClickSquare(string square)
        {
            if (selected != null)
            {
                List<LegalMoveDto> moves = MovesBetween(selected, square);
                if (moves.Count == 1)
                {
                    SendMove(moves[0].uci);
                    return;
                }
                if (moves.Count > 1)
                {
                    promotionChoices = moves;
                    return;
                }
            }
            selected = HasMovesFrom(square) && square != selected ? square : null;
        }

        private void DrawPromotionPicker()
        {
            Rect box = new Rect(BoardLeft + 90, BoardTop + 190, 300, 100);
            Fill(box, new Color32(0x1B, 0x24, 0x30, 0xF0));
            GUI.Label(new Rect(box.x + 10, box.y + 8, 280, 22), "Promote the pawn to:", labelStyle);
            float x = box.x + 10;
            foreach (LegalMoveDto move in promotionChoices)
            {
                if (GUI.Button(new Rect(x, box.y + 40, 66, 44), move.promotion))
                {
                    SendMove(move.uci);
                    return;
                }
                x += 70;
            }
        }

        private void DrawPanel()
        {
            float y = BoardTop;
            GUI.Label(new Rect(PanelLeft, y, PanelWidth, 44), StatusText(), labelStyle);
            y += 48;
            if (!string.IsNullOrEmpty(state.drawOffer) && state.IsActive)
            {
                GUI.Label(new Rect(PanelLeft, y, PanelWidth, 22), $"Draw offered by {state.drawOffer}", labelStyle);
                y += 24;
            }
            y = DrawActions(y);
            GUI.Label(new Rect(PanelLeft, y, PanelWidth, 40), notice, noticeStyle);
            y += 44;
            DrawHistory(new Rect(PanelLeft, y, PanelWidth, BoardTop + 8 * SquareSize - y));
        }

        private float DrawActions(float y)
        {
            if (Button(ref y, "New game")) Post("/api/chess/game", "{}");
            if (Button(ref y, "Flip board")) flipped = !flipped;
            if (!state.IsActive) return y;
            string turn = state.turn;
            if (Button(ref y, $"Resign ({turn})")) Post("/api/chess/resign", ColorBody(turn));
            if (string.IsNullOrEmpty(state.drawOffer))
            {
                if (Button(ref y, $"Offer draw ({turn})")) Post("/api/chess/offer-draw", ColorBody(turn));
            }
            else
            {
                string accepter = state.drawOffer == "white" ? "black" : "white";
                if (Button(ref y, $"Accept draw ({accepter})")) Post("/api/chess/accept-draw", ColorBody(accepter));
            }
            if ((state.threefoldClaimable || state.fiftyMoveClaimable) && Button(ref y, $"Claim draw ({turn})"))
            {
                Post("/api/chess/claim-draw", ColorBody(turn));
            }
            return y;
        }

        private bool Button(ref float y, string text)
        {
            bool pressed = GUI.Button(new Rect(PanelLeft, y, PanelWidth, 30), text);
            y += 36;
            return pressed;
        }

        private void DrawHistory(Rect area)
        {
            var text = new StringBuilder();
            for (int i = 0; i < state.history.Length; i += 2)
            {
                text.Append(i / 2 + 1).Append(". ").Append(state.history[i]);
                if (i + 1 < state.history.Length) text.Append("  ").Append(state.history[i + 1]);
                text.Append('\n');
            }
            float height = Mathf.Max(area.height, labelStyle.CalcHeight(new GUIContent(text.ToString()), area.width - 20));
            historyScroll = GUI.BeginScrollView(area, historyScroll, new Rect(0, 0, area.width - 20, height));
            GUI.Label(new Rect(0, 0, area.width - 20, height), text.ToString(), labelStyle);
            GUI.EndScrollView();
        }

        private string StatusText()
        {
            if (!state.IsActive) return $"Game over: {state.result} by {state.termination}";
            string side = state.turn == "white" ? "White" : "Black";
            return state.inCheck ? $"{side} to move — check" : $"{side} to move";
        }

        private void SendMove(string uci)
        {
            selected = null;
            promotionChoices = null;
            Post("/api/chess/move", $"{{\"color\":\"{state.turn}\",\"move\":\"{uci}\"}}");
        }

        private void Post(string path, string body)
        {
            notice = "";
            ChessBridge.Post(gameObject.name, path, body);
        }

        private static string ColorBody(string color) => $"{{\"color\":\"{color}\"}}";

        private bool HasMovesFrom(string square)
        {
            foreach (LegalMoveDto move in state.legalMoves)
            {
                if (move.from == square) return true;
            }
            return false;
        }

        private List<LegalMoveDto> MovesBetween(string from, string to)
        {
            var moves = new List<LegalMoveDto>();
            foreach (LegalMoveDto move in state.legalMoves)
            {
                if (move.from == from && move.to == to) moves.Add(move);
            }
            return moves;
        }

        private bool IsPartOfLastMove(string square) =>
            !string.IsNullOrEmpty(state.lastMove) &&
            (state.lastMove.Substring(0, 2) == square || state.lastMove.Substring(2, 2) == square);

        private char PieceOn(string square) => state.board[7 - (square[1] - '1')][square[0] - 'a'];

        // Row 0 is the top of the screen. White is at the bottom unless the board is flipped.
        private string SquareAt(int row, int column)
        {
            int file = flipped ? 7 - column : column;
            int rank = flipped ? row : 7 - row;
            return $"{Files[file]}{rank + 1}";
        }

        private static Rect SquareRect(int row, int column) =>
            new Rect(BoardLeft + column * SquareSize, BoardTop + row * SquareSize, SquareSize, SquareSize);

        private void Fill(Rect rect, Color color)
        {
            Color previous = GUI.color;
            GUI.color = color;
            GUI.DrawTexture(rect, pixel);
            GUI.color = previous;
        }
    }
}
