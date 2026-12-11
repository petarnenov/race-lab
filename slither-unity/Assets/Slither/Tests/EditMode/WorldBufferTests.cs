using System.Collections.Generic;
using NUnit.Framework;
using RaceLab.Slither.Board;
using UnityEngine;

namespace RaceLab.Slither.Tests
{
    public sealed class WorldBufferTests
    {
        private static WorldFrame Frame(int tick, params Vector2[] points)
        {
            return new WorldFrame
            {
                Tick = tick,
                TickSeconds = 0.25f,
                Radius = 50f,
                Snakes = new[] { new SnakeState { Id = "a", Name = "A", Width = 0.45f, Points = points } },
                Food = new Food[0],
            };
        }

        [Test]
        public void ProgressRunsFromZeroToOneOverOneTick()
        {
            var buffer = new WorldBuffer();
            Assert.AreEqual(1f, buffer.Progress(0f));
            buffer.Push(Frame(1, Vector2.zero), 10f);
            Assert.AreEqual(0f, buffer.Progress(10f));
            Assert.AreEqual(0.5f, buffer.Progress(10.125f), 1e-4f);
            Assert.AreEqual(1f, buffer.Progress(11f));
        }

        [Test]
        public void BlendMovesEachPointFromThePreviousFrameAndKeepsNewPointsInPlace()
        {
            var buffer = new WorldBuffer();
            buffer.Push(Frame(1, new Vector2(0f, 0f)), 0f);
            var latest = Frame(2, new Vector2(2f, 0f), new Vector2(1f, 0f));
            buffer.Push(latest, 0.25f);
            var points = new List<Vector2>();

            buffer.Blend(latest.Snakes[0], 0.5f, points);

            Assert.AreEqual(new Vector2(1f, 0f), points[0]);
            Assert.AreEqual(new Vector2(1f, 0f), points[1]);
        }
    }
}
