using System.Collections.Generic;
using NUnit.Framework;
using RaceLab.Maze.Board;
using UnityEngine;

namespace RaceLab.Maze.Tests
{
    public class BoardModelTests
    {
        [Test]
        public void ShowsConnectingUntilTheFirstFrame()
        {
            var model = new BoardModel();

            Assert.AreEqual("Connecting…", model.StatusText);
            Assert.AreEqual("Score: 0", model.ScoreText);
            Assert.AreEqual("Max Score: 0", model.BestText);
        }

        [TestCase(GameStatus.Ready, 0, "Press Space to start")]
        [TestCase(GameStatus.Running, 0, "Running")]
        [TestCase(GameStatus.Running, 4, "Get ready")]
        [TestCase(GameStatus.Over, 0, "Game over")]
        public void ShowsTheStatusOfTheGame(GameStatus status, int pauseTicks, string text)
        {
            var model = new BoardModel();
            model.Apply(Frame(status, pauseTicks));

            Assert.AreEqual(text, model.StatusText);
        }

        [Test]
        public void ShowsScoreMaxScoreLivesAndLevel()
        {
            var model = new BoardModel();
            model.Apply(Frame(GameStatus.Running, 0));

            Assert.AreEqual("Score: 340", model.ScoreText);
            Assert.AreEqual("Max Score: 1200", model.BestText);
            Assert.AreEqual("Lives: 2", model.LivesText);
            Assert.AreEqual("Level: 3", model.LevelText);
        }

        [Test]
        public void ShowsALostConnectionUntilTheStreamOpensAgain()
        {
            var model = new BoardModel();
            model.Apply(Frame(GameStatus.Running, 0));

            model.MarkDisconnected();
            Assert.AreEqual("Connection lost, reconnecting…", model.StatusText);
            model.MarkConnected();
            Assert.AreEqual("Running", model.StatusText);
        }

        private static MazeFrame Frame(GameStatus status, int pauseTicks) => new MazeFrame
        {
            Tick = 1,
            Status = status,
            Level = 3,
            Lives = 2,
            Score = 340,
            BestScore = 1200,
            PauseTicks = pauseTicks,
            Player = new Actor { Cell = new Vector2Int(10, 16), Heading = Vector2Int.zero },
            Chasers = new List<Chaser>(),
            Pellets = new List<string>(),
            Events = new HashSet<string>(),
        };
    }
}
