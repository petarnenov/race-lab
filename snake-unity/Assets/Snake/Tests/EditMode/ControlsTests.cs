using NUnit.Framework;
using RaceLab.Snake.Board;

namespace RaceLab.Snake.Tests
{
    public class ControlsTests
    {
        [Test]
        public void SendsTheDirectionAsThe2DPageDoes()
        {
            Assert.AreEqual("{\"direction\":\"left\"}", Controls.DirectionBody("left"));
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
