using System.Linq;
using NUnit.Framework;
using RaceLab.Maze.Board;
using UnityEngine;

namespace RaceLab.Maze.Tests
{
    public class FramesTests
    {
        private const string LayoutJson = "{\"width\":5,\"height\":3,\"tickMs\":200,\"walls\":[\"#####\",\"  =  \",\"#####\"]}";

        private const string StateJson =
            "{\"tick\":12,\"status\":\"running\",\"level\":2,\"lives\":3,\"score\":160,\"bestScore\":900,\"pauseTicks\":0," +
            "\"frightenedTicks\":7,\"player\":{\"x\":1,\"y\":1,\"direction\":\"left\",\"queuedDirection\":null}," +
            "\"chasers\":[{\"id\":\"ember\",\"x\":3,\"y\":1,\"direction\":\"up\",\"mode\":\"frightened\"}," +
            "{\"id\":\"dusk\",\"x\":2,\"y\":1,\"direction\":null,\"mode\":\"home\"}]," +
            "\"pellets\":[\"     \",\"o . .\",\"     \"],\"events\":[\"pellet\",\"chaser-eaten\",\"agent-hint\"]}";

        [Test]
        public void ReadsTheLayout()
        {
            Assert.IsTrue(Frames.TryParseLayout(LayoutJson, out var layout));
            Assert.AreEqual(5, layout.Width);
            Assert.AreEqual(3, layout.Height);
            Assert.AreEqual(0.2f, layout.TickSeconds, 1e-6f);
            Assert.IsTrue(layout.IsDoor(new Vector2Int(2, 1)));
        }

        [TestCase("{\"width\":5,\"height\":2,\"tickMs\":200,\"walls\":[\"#####\",\"  =  \",\"#####\"]}")]
        [TestCase("{\"width\":5,\"height\":3,\"tickMs\":200,\"walls\":[\"#####\",\"  =\",\"#####\"]}")]
        [TestCase("{\"width\":5,\"height\":3,\"tickMs\":200,\"walls\":[\"#####\",\"  x  \",\"#####\"]}")]
        [TestCase("{\"width\":5,\"height\":3,\"walls\":[\"#####\",\"     \",\"#####\"]}")]
        [TestCase("not json")]
        public void RefusesABrokenLayout(string json)
        {
            Assert.IsFalse(Frames.TryParseLayout(json, out _));
        }

        [Test]
        public void ReadsAState()
        {
            Assert.IsTrue(Frames.TryParseState(StateJson, Layout(), out var frame));

            Assert.AreEqual(12, frame.Tick);
            Assert.AreEqual(GameStatus.Running, frame.Status);
            Assert.AreEqual(2, frame.Level);
            Assert.AreEqual(3, frame.Lives);
            Assert.AreEqual(160, frame.Score);
            Assert.AreEqual(900, frame.BestScore);
            Assert.AreEqual(7, frame.FrightenedTicks);
            Assert.AreEqual(new Vector2Int(1, 1), frame.Player.Cell);
            Assert.AreEqual(Vector2Int.left, frame.Player.Heading);
            CollectionAssert.AreEqual(new[] { "ember", "dusk" }, frame.Chasers.Select(chaser => chaser.Id));
            Assert.AreEqual(ChaserMode.Frightened, frame.Chasers[0].Mode);
            Assert.AreEqual(new Vector2Int(0, -1), frame.Chasers[0].Body.Heading, "up is toward row 0");
            Assert.AreEqual(Vector2Int.zero, frame.Chasers[1].Body.Heading);
            Assert.AreEqual("o . .", frame.Pellets[1]);
        }

        [Test]
        public void KeepsOnlyTheEventsItKnows()
        {
            Frames.TryParseState(StateJson, Layout(), out var frame);

            Assert.IsTrue(frame.Has(GameEvents.Pellet));
            Assert.IsTrue(frame.Has(GameEvents.ChaserEaten));
            Assert.IsFalse(frame.Has(GameEvents.LifeLost));
            Assert.AreEqual(2, frame.Events.Count);
        }

        [TestCase("\"status\":\"running\"", "\"status\":\"paused\"")]
        [TestCase("\"direction\":\"left\"", "\"direction\":\"west\"")]
        [TestCase("\"mode\":\"home\"", "\"mode\":\"asleep\"")]
        [TestCase("\"id\":\"dusk\"", "\"id\":\"shadow\"")]
        [TestCase("\"x\":3,", "\"x\":5,")]
        [TestCase("\"o . .\"", "\"o . x\"")]
        [TestCase("\"o . .\"", "\"o .\"")]
        [TestCase("\"level\":2,", "")]
        public void RefusesAStateTheBoardCannotDraw(string part, string replacement)
        {
            Assert.IsFalse(Frames.TryParseState(StateJson.Replace(part, replacement), Layout(), out _));
        }

        private static MazeLayout Layout()
        {
            Frames.TryParseLayout(LayoutJson, out var layout);
            return layout;
        }
    }
}
