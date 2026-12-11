using System.Collections.Generic;
using NUnit.Framework;
using RaceLab.Snake.Board;
using UnityEngine;

namespace RaceLab.Snake.Tests
{
    public class SlitherTests
    {
        private static readonly List<Vector2Int> Start = new List<Vector2Int> { new Vector2Int(10, 10), new Vector2Int(9, 10) };
        private static readonly List<Vector2Int> MovedRight = new List<Vector2Int> { new Vector2Int(11, 10), new Vector2Int(10, 10) };

        [Test]
        public void AppearsAtOnceOnTheFirstFrame()
        {
            var slither = new Slither();
            slither.Follow(Start, now: 0f);

            Assert.AreEqual(BoardGrid.ToWorld(Start[0]), slither.PositionOf(0, 0f));
        }

        [Test]
        public void GlidesEachSegmentToItsNewCellOverOneTick()
        {
            var slither = new Slither();
            slither.Follow(Start, now: 0f);
            slither.Follow(MovedRight, now: 0.5f);

            var halfway = slither.PositionOf(0, 0.5f + slither.TickSeconds / 2f);
            Assert.AreEqual((BoardGrid.ToWorld(Start[0]).x + BoardGrid.ToWorld(MovedRight[0]).x) / 2f, halfway.x, 1e-4f);
            Assert.AreEqual(BoardGrid.ToWorld(MovedRight[1]), slither.PositionOf(1, 5f));
        }

        [Test]
        public void JumpsWhenTheSnakeIsFarFromWhereItWasDrawn()
        {
            var slither = new Slither();
            slither.Follow(Start, now: 0f);
            var restarted = new List<Vector2Int> { new Vector2Int(2, 2), new Vector2Int(1, 2) };
            slither.Follow(restarted, now: 0.5f);

            Assert.AreEqual(BoardGrid.ToWorld(restarted[0]), slither.PositionOf(0, 0.5f));
        }
    }
}
