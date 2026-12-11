using NUnit.Framework;
using RaceLab.Maze.Board;
using UnityEngine;

namespace RaceLab.Maze.Tests
{
    public class ControlsTests
    {
        [TestCase(KeyCode.UpArrow, "up")]
        [TestCase(KeyCode.W, "up")]
        [TestCase(KeyCode.DownArrow, "down")]
        [TestCase(KeyCode.S, "down")]
        [TestCase(KeyCode.LeftArrow, "left")]
        [TestCase(KeyCode.A, "left")]
        [TestCase(KeyCode.RightArrow, "right")]
        [TestCase(KeyCode.D, "right")]
        [TestCase(KeyCode.Space, null)]
        [TestCase(KeyCode.Q, null)]
        public void MapsArrowsAndWasdToDirections(KeyCode key, string direction)
        {
            Assert.AreEqual(direction, Controls.DirectionFor(key));
        }

        [Test]
        public void SendsTheDirectionAsTheApiExpects()
        {
            Assert.AreEqual("{\"direction\":\"left\"}", Controls.DirectionBody("left"));
        }

        [TestCase(GameStatus.Ready, true)]
        [TestCase(GameStatus.Over, true)]
        [TestCase(GameStatus.Running, false)]
        public void StartsANewGameOnlyWhenNoneRuns(GameStatus status, bool canStart)
        {
            Assert.AreEqual(canStart, Controls.CanStart(status));
        }

        [Test]
        public void DoesNotStartBeforeTheFirstFrame()
        {
            Assert.IsFalse(Controls.CanStart(null));
        }

        [TestCase(200, null)]
        [TestCase(409, null)]
        [TestCase(400, "The game server refused the request")]
        [TestCase(0, "Could not reach the game server")]
        public void AnnouncesOnlyRefusedOrFailedRequests(int status, string notice)
        {
            Assert.AreEqual(notice, Controls.NoticeFor(status));
        }
    }
}
