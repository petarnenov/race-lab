using NUnit.Framework;
using RaceLab.Maze.Board;
using UnityEngine;

namespace RaceLab.Maze.Tests
{
    public class CellMotionTests
    {
        private const int Width = 21;

        [Test]
        public void MovesPartWayToTheNextCell()
        {
            AssertNear(new Vector2(5.25f, 3f), StepMotion.Between(new Vector2Int(5, 3), new Vector2Int(6, 3), 0.25f, Width));
            AssertNear(new Vector2(5f, 2.5f), StepMotion.Between(new Vector2Int(5, 3), new Vector2Int(5, 2), 0.5f, Width));
        }

        [Test]
        public void StopsAtTheNextCell()
        {
            AssertNear(new Vector2(6f, 3f), StepMotion.Between(new Vector2Int(5, 3), new Vector2Int(6, 3), 1.7f, Width));
        }

        [Test]
        public void LeavesThroughTheLeftTunnelAndComesBackOnTheRight()
        {
            var from = new Vector2Int(0, 10);
            var to = new Vector2Int(Width - 1, 10);

            AssertNear(new Vector2(-0.3f, 10f), StepMotion.Between(from, to, 0.3f, Width));
            AssertNear(new Vector2(Width - 1 + 0.3f, 10f), StepMotion.Between(from, to, 0.7f, Width));
            AssertNear(new Vector2(Width - 1, 10f), StepMotion.Between(from, to, 1f, Width));
        }

        [Test]
        public void LeavesThroughTheRightTunnelAndComesBackOnTheLeft()
        {
            AssertNear(new Vector2(Width - 1 + 0.4f, 10f), StepMotion.Between(new Vector2Int(Width - 1, 10), new Vector2Int(0, 10), 0.4f, Width));
            AssertNear(new Vector2(-0.2f, 10f), StepMotion.Between(new Vector2Int(Width - 1, 10), new Vector2Int(0, 10), 0.8f, Width));
        }

        [Test]
        public void JumpsAtOnceAfterAReset()
        {
            AssertNear(new Vector2(10f, 16f), StepMotion.Between(new Vector2Int(3, 1), new Vector2Int(10, 16), 0.1f, Width));
        }

        [Test]
        public void StartsFromTheCellOfThePreviousFrame()
        {
            var motion = new CellMotion(Width);
            motion.MoveTo(new Vector2Int(4, 4), now: 0f);
            AssertNear(new Vector2(4f, 4f), motion.PositionAt(0.05f, 0.2f));

            motion.MoveTo(new Vector2Int(5, 4), now: 1f);
            AssertNear(new Vector2(4.5f, 4f), motion.PositionAt(1.1f, 0.2f));
            AssertNear(new Vector2(5f, 4f), motion.PositionAt(1.5f, 0.2f));
        }

        private static void AssertNear(Vector2 expected, Vector2 actual)
        {
            Assert.AreEqual(expected.x, actual.x, 1e-4f, $"x of {actual}");
            Assert.AreEqual(expected.y, actual.y, 1e-4f, $"y of {actual}");
        }
    }
}
