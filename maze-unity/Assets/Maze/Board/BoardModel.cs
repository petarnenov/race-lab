namespace RaceLab.Maze.Board
{
    // The latest state of the game as the board knows it, with the texts of its HUD.
    public sealed class BoardModel
    {
        public const string ConnectingText = "Connecting…";
        public const string DisconnectedText = "Connection lost, reconnecting…";
        public const string ReadyText = "Press Space to start";
        public const string GetReadyText = "Get ready";
        public const string RunningText = "Running";
        public const string OverText = "Game over";

        public bool Connected { get; private set; }
        public GameStatus? Status { get; private set; }
        public int Score { get; private set; }
        public int BestScore { get; private set; }
        public int Lives { get; private set; }
        public int Level { get; private set; }
        public int PauseTicks { get; private set; }

        public string ScoreText => $"Score: {Score}";
        public string BestText => $"Max Score: {BestScore}";
        public string LivesText => $"Lives: {Lives}";
        public string LevelText => $"Level: {Level}";

        public string StatusText
        {
            get
            {
                if (Status == null) return ConnectingText;
                if (!Connected) return DisconnectedText;
                switch (Status.Value)
                {
                    case GameStatus.Ready: return ReadyText;
                    case GameStatus.Over: return OverText;
                    default: return PauseTicks > 0 ? GetReadyText : RunningText;
                }
            }
        }

        public void Apply(MazeFrame frame)
        {
            Connected = true;
            Status = frame.Status;
            Score = frame.Score;
            BestScore = frame.BestScore;
            Lives = frame.Lives;
            Level = frame.Level;
            PauseTicks = frame.PauseTicks;
        }

        public void MarkConnected() => Connected = true;

        public void MarkDisconnected() => Connected = false;
    }
}
