using System.Linq;
using NUnit.Framework;

namespace RaceLab.Chess.Tests
{
    public sealed class MoveRuleTests
    {
        private static string[] LegalUci(string fen) => Fen.Parse(fen).LegalMoves().Select(move => move.Uci).ToArray();

        [Test]
        public void CastlingIsRefusedThroughAnAttackedSquare()
        {
            string[] moves = LegalUci("4k3/8/8/8/8/8/5r2/R3K2R w KQ - 0 1");
            Assert.That(moves, Does.Not.Contain("e1g1"));
            Assert.That(moves, Does.Contain("e1c1"));
        }

        [Test]
        public void CastlingIsRefusedWhileInCheck()
        {
            string[] moves = LegalUci("4k3/8/8/8/8/8/4r3/R3K2R w KQ - 0 1");
            Assert.That(moves, Does.Not.Contain("e1g1").And.Not.Contain("e1c1"));
        }

        [Test]
        public void QueensideCastlingAllowsAnAttackedRookPassageSquare()
        {
            string[] moves = LegalUci("1r2k3/8/8/8/8/8/8/R3K3 w Q - 0 1");
            Assert.That(moves, Does.Contain("e1c1"));
        }

        [Test]
        public void MovingTheRookLosesThatCastlingRight()
        {
            var game = GameTestSupport.GameFrom("r3k2r/8/8/8/8/8/8/R3K2R w KQkq - 0 1").PlayAll("h1h2", "a8a7", "h2h1", "a7a8");
            Assert.That(Fen.Write(game.Position), Does.Contain(" Qk "));
        }

        [Test]
        public void EnPassantIsAllowedOnlyRightAfterTheDoublePush()
        {
            var game = GameTestSupport.GameFrom("4k3/3p4/8/4P3/8/8/8/4K3 b - - 0 1").PlayAll("d7d5");
            Assert.That(game.Position.LegalMoves().Select(move => move.Uci), Does.Contain("e5d6"));
            game.PlayAll("e1e2", "e8e7");
            Assert.That(game.Position.LegalMoves().Select(move => move.Uci), Does.Not.Contain("e5d6"));
        }

        [Test]
        public void EnPassantThatExposesTheKingIsIllegal()
        {
            string[] moves = LegalUci("8/8/8/K2pP2r/8/8/8/4k3 w - d6 0 1");
            Assert.That(moves, Does.Not.Contain("e5d6"));
        }

        [Test]
        public void APawnOnTheLastRankPromotesToAnyOfFourPieces()
        {
            string[] moves = LegalUci("4k3/P7/8/8/8/8/8/4K3 w - - 0 1");
            Assert.That(moves, Is.SupersetOf(new[] { "a7a8q", "a7a8r", "a7a8b", "a7a8n" }));
            Assert.That(moves, Does.Not.Contain("a7a8"));
        }

        [Test]
        public void APinnedPieceCannotLeaveThePin()
        {
            string[] moves = LegalUci("4k3/4r3/8/8/8/8/4N3/4K3 w - - 0 1");
            Assert.That(moves.Where(move => move.StartsWith("e2")), Is.Empty);
        }
    }
}
