using System.Collections.Generic;
using UnityEngine;

namespace RaceLab.Snake.Board
{
    // What happened between two snake frames, for the effects of the board.
    public enum SnakeChange
    {
        None,
        Ate,
        Died,
        Restarted,
    }

    // The latest state of the game as the board knows it, with the texts of the 2D page.
    public sealed class BoardModel
    {
        public const string ConnectingText = "Connecting…";
        public const string DisconnectedText = "Connection lost, reconnecting…";

        private static readonly Dictionary<GameStatus, string> StatusTexts = new Dictionary<GameStatus, string>
        {
            { GameStatus.Ready, "Press Start to play" },
            { GameStatus.Running, "Running" },
            { GameStatus.Over, "Game over" },
        };

        public bool Connected { get; private set; }
        public GameStatus? Status { get; private set; }
        public int Score { get; private set; }
        public int BestScore { get; private set; }
        public IReadOnlyList<Vector2Int> Segments { get; private set; } = new List<Vector2Int>();
        public Vector2Int? Mouse { get; private set; }
        public Vector2Int? Poison { get; private set; }

        public string ScoreText => $"Score: {Score}";
        public string BestText => $"Max Score: {BestScore}";

        public string StatusText
        {
            get
            {
                if (Status == null) return ConnectingText;
                return Connected ? StatusTexts[Status.Value] : DisconnectedText;
            }
        }

        public SnakeChange ApplySnake(SnakeFrame frame)
        {
            var change = ChangeTo(frame);
            Connected = true;
            Status = frame.Status;
            Score = frame.Score;
            BestScore = frame.BestScore;
            Segments = frame.Segments;
            return change;
        }

        public void ApplyMouse(MouseFrame frame)
        {
            Connected = true;
            Mouse = frame.Mouse;
            Poison = frame.Poison;
        }

        public void MarkConnected() => Connected = true;

        public void MarkDisconnected() => Connected = false;

        private SnakeChange ChangeTo(SnakeFrame frame)
        {
            if (Status == null) return SnakeChange.None;
            if (frame.Status == GameStatus.Over && Status != GameStatus.Over) return SnakeChange.Died;
            if (frame.Status == GameStatus.Ready && Status != GameStatus.Ready) return SnakeChange.Restarted;
            if (frame.Score > Score && frame.Status != GameStatus.Ready) return SnakeChange.Ate;
            return SnakeChange.None;
        }
    }
}
