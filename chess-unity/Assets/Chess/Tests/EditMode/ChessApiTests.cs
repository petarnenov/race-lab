using System.Collections.Generic;
using NUnit.Framework;

namespace RaceLab.Chess.Tests
{
    public sealed class ChessApiTests
    {
        private ChessApi api;
        private List<string> published;

        [SetUp]
        public void CreateApi()
        {
            api = new ChessApi();
            published = new List<string>();
            api.Subscribe(published.Add);
        }

        [Test]
        public void ASubscriberGetsTheCurrentStateAtOnce()
        {
            Assert.That(published, Has.Count.EqualTo(1));
            Assert.That(published[0], Does.StartWith("{\"seq\":1,\"status\":\"active\",\"turn\":\"white\""));
        }

        [Test]
        public void ALegalMoveIsPlayedAndPublished()
        {
            ApiResponse response = api.Handle("POST", "/move", "{\"color\":\"white\",\"move\":\"e2e4\"}");
            Assert.That(response.Status, Is.EqualTo(200));
            Assert.That(response.Json, Does.Contain("\"turn\":\"black\"").And.Contain("\"history\":[\"e4\"]"));
            Assert.That(published, Has.Count.EqualTo(2));
            Assert.That(published[1], Is.EqualTo(response.Json));
        }

        [TestCase("{\"color\":\"black\",\"move\":\"e7e5\"}", 409, "not-your-turn")]
        [TestCase("{\"color\":\"white\",\"move\":\"e2e5\"}", 409, "illegal-move")]
        [TestCase("{\"color\":\"red\",\"move\":\"e2e4\"}", 400, "invalid-color")]
        [TestCase("{\"color\":\"white\"}", 400, "invalid-move")]
        [TestCase("{\"color\":\"white\",\"move\":4}", 400, "invalid-move")]
        [TestCase("[]", 400, "invalid-body")]
        [TestCase("{\"color\":\"white\",\"move\":\"e2e4\"} x", 400, "invalid-body")]
        public void ARefusedMoveChangesNothing(string body, int status, string error)
        {
            ApiResponse response = api.Handle("POST", "/move", body);
            Assert.That(response.Status, Is.EqualTo(status));
            Assert.That(response.Json, Is.EqualTo("{\"error\":\"" + error + "\"}"));
            Assert.That(published, Has.Count.EqualTo(1));
        }

        [Test]
        public void ANewGameStartsFromTheInitialPosition()
        {
            api.Handle("POST", "/move", "{\"color\":\"white\",\"move\":\"e2e4\"}");
            ApiResponse response = api.Handle("POST", "/game", "");
            Assert.That(response.Json, Does.Contain("\"fen\":\"" + Fen.Initial + "\""));
            Assert.That(response.Json, Does.Contain("\"seq\":3"));
        }

        [Test]
        public void AFailedClaimWithAMoveAnswersRejectedWithTheNewState()
        {
            ApiResponse response = api.Handle("POST", "/claim-draw", "{\"color\":\"white\",\"move\":\"e2e4\"}");
            Assert.That(response.Status, Is.EqualTo(200));
            Assert.That(response.Json, Does.StartWith("{\"claim\":\"rejected\",\"state\":{\"seq\":2,"));
        }

        [Test]
        public void ResignationEndsTheGame()
        {
            ApiResponse response = api.Handle("POST", "/resign", "{\"color\":\"black\"}");
            Assert.That(response.Json, Does.Contain("\"result\":\"1-0\",\"termination\":\"resignation\""));
            Assert.That(response.Json, Does.Contain("\"legalMoves\":[]"));
        }

        [Test]
        public void LegalMovesDescribeEachMove()
        {
            string state = api.Handle("GET", "/state", "").Json;
            Assert.That(state, Does.Contain(
                "{\"uci\":\"g1f3\",\"san\":\"Nf3\",\"piece\":\"knight\",\"from\":\"g1\",\"to\":\"f3\",\"capture\":null,\"promotion\":null,\"castle\":null,\"check\":false,\"mate\":false,\"repetitions\":0,\"attackedBy\":[],\"defendedBy\":[{\"piece\":\"pawn\",\"square\":\"e2\"},{\"piece\":\"pawn\",\"square\":\"g2\"}]}"));
        }

        [Test]
        public void AMoveBackToAnEarlierPositionCountsItsAppearances()
        {
            foreach (string body in new[]
            {
                "{\"color\":\"white\",\"move\":\"g1f3\"}",
                "{\"color\":\"black\",\"move\":\"g8f6\"}",
                "{\"color\":\"white\",\"move\":\"f3g1\"}",
            })
            {
                api.Handle("POST", "/move", body);
            }
            string state = api.Handle("GET", "/state", "").Json;
            Assert.That(state, Does.Contain("\"repetitionCount\":1"));
            Assert.That(state, Does.Contain("\"uci\":\"f6g8\",\"san\":\"Ng8\"").And.Contain("\"mate\":false,\"repetitions\":1,"));
        }

        [Test]
        public void UnknownRoutesAreNotFound()
        {
            Assert.That(api.Handle("DELETE", "/move", "").Status, Is.EqualTo(404));
            Assert.That(api.Handle("POST", "/nothing", "{}").Status, Is.EqualTo(404));
        }
    }
}
