using System.Collections.Generic;
using NUnit.Framework;
using RaceLab.Snake.Board;
using UnityEngine;

namespace RaceLab.Snake.Tests
{
    public class BoardModelTests
    {
        [Test]
        public void ShowsConnectingUntilTheFirstSnakeFrame()
        {
            var model = new BoardModel();

            Assert.AreEqual("Connecting…", model.StatusText);
            Assert.AreEqual("Score: 0", model.ScoreText);
            Assert.AreEqual("Max Score: 0", model.BestText);
        }

        [TestCase(GameStatus.Ready, "Press Start to play")]
        [TestCase(GameStatus.Running, "Running")]
        [TestCase(GameStatus.Over, "Game over")]
        public void ShowsTheStatusTextsOfThe2DPage(GameStatus status, string text)
        {
            var model = new BoardModel();
            model.ApplySnake(Frame(status, score: 3, best: 9));

            Assert.AreEqual(text, model.StatusText);
            Assert.AreEqual("Score: 3", model.ScoreText);
            Assert.AreEqual("Max Score: 9", model.BestText);
        }

        [Test]
        public void ShowsALostConnectionUntilTheStreamOpensAgain()
        {
            var model = new BoardModel();
            model.ApplySnake(Frame(GameStatus.Running, 0, 0));

            model.MarkDisconnected();
            Assert.AreEqual("Connection lost, reconnecting…", model.StatusText);
            model.MarkConnected();
            Assert.AreEqual("Running", model.StatusText);
        }

        [Test]
        public void TellsAMealADeathAndARestart()
        {
            var model = new BoardModel();
            Assert.AreEqual(SnakeChange.None, model.ApplySnake(Frame(GameStatus.Running, 0, 0)));

            Assert.AreEqual(SnakeChange.Ate, model.ApplySnake(Frame(GameStatus.Running, 1, 1)));
            Assert.AreEqual(SnakeChange.None, model.ApplySnake(Frame(GameStatus.Running, 1, 1)));
            Assert.AreEqual(SnakeChange.Died, model.ApplySnake(Frame(GameStatus.Over, 1, 1)));
            Assert.AreEqual(SnakeChange.Restarted, model.ApplySnake(Frame(GameStatus.Ready, 0, 1)));
        }

        [Test]
        public void KeepsTheMouseAndThePoisonOfTheLatestFrame()
        {
            var model = new BoardModel();
            model.ApplyMouse(new MouseFrame { Tick = 1, Mouse = new Vector2Int(2, 3), Poison = new Vector2Int(5, 5) });
            model.ApplyMouse(new MouseFrame { Tick = 2, Mouse = new Vector2Int(2, 3), Poison = null });

            Assert.AreEqual(new Vector2Int(2, 3), model.Mouse);
            Assert.IsNull(model.Poison);
        }

        private static SnakeFrame Frame(GameStatus status, int score, int best) => new SnakeFrame
        {
            Tick = 1,
            Status = status,
            Score = score,
            BestScore = best,
            Segments = new List<Vector2Int> { new Vector2Int(10, 10) },
        };
    }
}
