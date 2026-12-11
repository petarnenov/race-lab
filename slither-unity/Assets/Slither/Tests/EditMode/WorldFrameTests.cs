using NUnit.Framework;
using RaceLab.Slither.Board;
using UnityEngine;

namespace RaceLab.Slither.Tests
{
    public sealed class WorldFrameTests
    {
        private const string Frame =
            "{\"tick\":7,\"tickMs\":250,\"radius\":50,\"snakes\":[{\"id\":\"a\",\"name\":\"Ana\",\"driver\":\"jev\",\"hue\":3,\"score\":12,\"width\":0.46,\"heading\":1.5,\"boost\":true,\"points\":[1,2,1.5,2]}],\"food\":[3,4,1,5,-6,7.5,2,11]}";

        [Test]
        public void ParsesSnakesAndFood()
        {
            Assert.IsTrue(WorldFrame.TryParse(Frame, out var frame));
            Assert.AreEqual(7, frame.Tick);
            Assert.AreEqual(0.25f, frame.TickSeconds, 1e-6f);
            Assert.AreEqual(50f, frame.Radius);
            var snake = frame.Find("a");
            Assert.AreEqual("Ana", snake.Name);
            Assert.IsTrue(snake.DrivenByJev);
            Assert.IsFalse(snake.IsBot);
            Assert.AreEqual("Ana · Jev", snake.Label);
            Assert.IsTrue(snake.Boost);
            Assert.AreEqual(12, snake.Score);
            Assert.AreEqual(new Vector2(1f, 2f), snake.Head);
            Assert.AreEqual(2, snake.Points.Length);
            Assert.AreEqual(2, frame.Food.Count);
            Assert.AreEqual(new Vector2(-6f, 7.5f), frame.Food[1].Position);
            Assert.AreEqual(2, frame.Food[1].Value);
            Assert.AreEqual(11, frame.Food[1].Hue);
        }

        [Test]
        public void LabelsBotsAndPeople()
        {
            Assert.AreEqual("Viper · bot", new SnakeState { Name = "Viper", IsBot = true }.Label);
            Assert.AreEqual("Ana", new SnakeState { Name = "Ana" }.Label);
            Assert.IsTrue(WorldFrame.TryParse(Frame.Replace("\"jev\"", "\"bot\""), out var frame));
            Assert.IsTrue(frame.Find("a").IsBot);
        }

        [Test]
        public void RefusesBrokenFrames()
        {
            Assert.IsFalse(WorldFrame.TryParse("not json", out _));
            Assert.IsFalse(WorldFrame.TryParse("{\"tick\":1,\"tickMs\":250,\"radius\":50,\"snakes\":[],\"food\":[1,2,3]}", out _));
            Assert.IsFalse(WorldFrame.TryParse("{\"tick\":1,\"tickMs\":250,\"radius\":50,\"snakes\":[{\"id\":\"a\",\"name\":\"A\",\"hue\":0,\"score\":0,\"width\":0.4,\"points\":[1]}],\"food\":[]}", out _));
            Assert.IsFalse(WorldFrame.TryParse("{\"tick\":1,\"radius\":50,\"snakes\":[],\"food\":[]}", out _));
        }

        [Test]
        public void FindAnswersNullForAnUnknownOrEmptyId()
        {
            Assert.IsTrue(WorldFrame.TryParse(Frame, out var frame));
            Assert.IsNull(frame.Find("b"));
            Assert.IsNull(frame.Find(""));
        }
    }
}
