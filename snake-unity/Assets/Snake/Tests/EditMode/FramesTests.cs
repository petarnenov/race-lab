using NUnit.Framework;
using RaceLab.Snake.Board;
using UnityEngine;

namespace RaceLab.Snake.Tests
{
    public class FramesTests
    {
        private const string SnakeJson =
            "{\"tick\":4,\"status\":\"running\",\"score\":2,\"direction\":\"up\",\"segments\":[{\"x\":10,\"y\":9},{\"x\":10,\"y\":10}],\"bestScore\":7}";

        [Test]
        public void ReadsASnakeFrame()
        {
            Assert.IsTrue(Frames.TryParseSnake(SnakeJson, out var frame));
            Assert.AreEqual(4, frame.Tick);
            Assert.AreEqual(GameStatus.Running, frame.Status);
            Assert.AreEqual(2, frame.Score);
            Assert.AreEqual(7, frame.BestScore);
            CollectionAssert.AreEqual(new[] { new Vector2Int(10, 9), new Vector2Int(10, 10) }, frame.Segments);
        }

        [TestCase("{\"tick\":1,\"status\":\"paused\",\"score\":0,\"direction\":\"up\",\"segments\":[],\"bestScore\":0}")]
        [TestCase("{\"tick\":1,\"status\":\"ready\",\"score\":0,\"direction\":\"north\",\"segments\":[],\"bestScore\":0}")]
        [TestCase("{\"tick\":1,\"status\":\"ready\",\"score\":0,\"direction\":\"up\",\"segments\":[{\"x\":20,\"y\":0}],\"bestScore\":0}")]
        [TestCase("{\"tick\":1,\"status\":\"ready\",\"score\":0,\"direction\":\"up\",\"segments\":[]}")]
        [TestCase("not json")]
        public void RefusesASnakeFrameThePageWouldRefuse(string json)
        {
            Assert.IsFalse(Frames.TryParseSnake(json, out _));
        }

        [Test]
        public void ReadsAMouseFrameWithAPoisonousMouse()
        {
            Assert.IsTrue(Frames.TryParseMouse("{\"tick\":3,\"x\":4,\"y\":5,\"poison\":{\"x\":8,\"y\":1}}", out var frame));
            Assert.AreEqual(new Vector2Int(4, 5), frame.Mouse);
            Assert.AreEqual(new Vector2Int(8, 1), frame.Poison);
        }

        [Test]
        public void ReadsAMouseFrameWithoutAPoisonousMouse()
        {
            Assert.IsTrue(Frames.TryParseMouse("{\"tick\":3,\"x\":4,\"y\":5,\"poison\":null}", out var frame));
            Assert.IsNull(frame.Poison);
        }

        [TestCase("{\"tick\":3,\"x\":4,\"y\":5}")]
        [TestCase("{\"tick\":3,\"x\":4,\"y\":5,\"poison\":{\"x\":-1,\"y\":1}}")]
        [TestCase("{\"tick\":3,\"x\":24,\"y\":5,\"poison\":null}")]
        public void RefusesAMouseFrameThePageWouldRefuse(string json)
        {
            Assert.IsFalse(Frames.TryParseMouse(json, out _));
        }
    }
}
