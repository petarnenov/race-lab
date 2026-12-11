using NUnit.Framework;
using RaceLab.Maze.Board;

namespace RaceLab.Maze.Tests
{
    public class ChompTests
    {
        [Test]
        public void TheJawOpensWideHalfwayThroughABiteAndClosesAfterIt()
        {
            Assert.AreEqual(Chomp.BiteAngle, Chomp.JawAngle(Chomp.BiteSeconds / 2f, 0f), 1e-3f);
            Assert.LessOrEqual(Chomp.JawAngle(Chomp.BiteSeconds, 0f), Chomp.BreathAngle);
        }

        [Test]
        public void WithoutABiteTheJawOnlyBreathes()
        {
            for (var now = 0f; now < 3f; now += 0.1f)
            {
                var angle = Chomp.JawAngle(float.PositiveInfinity, now);
                Assert.That(angle, Is.InRange(0f, Chomp.BreathAngle));
            }
        }
    }
}
