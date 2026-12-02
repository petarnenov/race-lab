using NUnit.Framework;

namespace RaceLab.Chess.Tests
{
    public sealed class GameEndTests
    {
        [Test]
        public void FoolsMateIsCheckmateForBlack()
        {
            var game = new ChessGame().PlayAll("f2f3", "e7e5", "g2g4", "d8h4");
            Assert.That(game.Termination, Is.EqualTo(Termination.Checkmate));
            Assert.That(game.Result, Is.EqualTo("0-1"));
        }

        [Test]
        public void NoLegalMoveWithoutCheckIsStalemate()
        {
            var game = GameTestSupport.GameFrom("7k/8/5Q2/8/8/8/8/K7 w - - 0 1").PlayAll("f6g6");
            Assert.That(game.Termination, Is.EqualTo(Termination.Stalemate));
            Assert.That(game.Result, Is.EqualTo("1/2-1/2"));
        }

        [TestCase("4k3/8/8/8/8/8/8/4K2B b - - 0 1")]
        [TestCase("4k3/8/8/8/8/8/8/4K2N b - - 0 1")]
        [TestCase("4k3/8/8/8/8/8/8/4K3 b - - 0 1")]
        [TestCase("2b1k3/8/8/8/8/8/8/4KB2 b - - 0 1")]
        public void APositionWithoutMatingMaterialIsDead(string fen)
        {
            var game = GameTestSupport.GameFrom(fen);
            Assert.That(game.Termination, Is.EqualTo(Termination.InsufficientMaterial));
        }

        [TestCase("1b2k3/8/8/8/8/8/8/4KB2 b - - 0 1")]
        [TestCase("4k3/8/8/8/8/8/8/3NKN2 b - - 0 1")]
        [TestCase("4kn2/8/8/8/8/8/8/4KB2 b - - 0 1")]
        public void APositionWithMatingMaterialGoesOn(string fen)
        {
            Assert.That(GameTestSupport.GameFrom(fen).IsOver, Is.False);
        }

        [Test]
        public void CapturingTheLastMatingMaterialEndsTheGame()
        {
            var game = GameTestSupport.GameFrom("4k3/8/8/8/8/8/3r4/4K3 w - - 0 1").PlayAll("e1d2");
            Assert.That(game.Termination, Is.EqualTo(Termination.InsufficientMaterial));
        }

        [Test]
        public void TheFifthRepetitionEndsTheGameWithoutAClaim()
        {
            var game = new ChessGame();
            for (int i = 0; i < 3; i++) game.PlayAll("g1f3", "g8f6", "f3g1", "f6g8");
            Assert.That(game.IsOver, Is.False);
            game.PlayAll("g1f3", "g8f6", "f3g1", "f6g8");
            Assert.That(game.Termination, Is.EqualTo(Termination.FivefoldRepetition));
        }

        [Test]
        public void SeventyFiveMovesWithoutCaptureOrPawnMoveEndTheGame()
        {
            var game = GameTestSupport.GameFrom("4k3/8/8/8/8/8/8/R3K3 w - - 149 90").PlayAll("a1a2");
            Assert.That(game.Termination, Is.EqualTo(Termination.SeventyFiveMoveRule));
        }

        [Test]
        public void CheckmateOnTheSeventyFifthMoveStands()
        {
            var game = GameTestSupport.GameFrom("7k/8/6K1/8/8/8/8/R7 w - - 149 90").PlayAll("a1a8");
            Assert.That(game.Termination, Is.EqualTo(Termination.Checkmate));
            Assert.That(game.Result, Is.EqualTo("1-0"));
        }

        [Test]
        public void ResignationGivesTheGameToTheOpponent()
        {
            var game = new ChessGame();
            Assert.That(game.Resign(Side.White), Is.EqualTo(Refusal.None));
            Assert.That(game.Result, Is.EqualTo("0-1"));
            Assert.That(game.Termination, Is.EqualTo(Termination.Resignation));
        }

        [Test]
        public void NoMoveIsAcceptedAfterTheEnd()
        {
            var game = new ChessGame();
            game.Resign(Side.Black);
            Assert.That(game.Play(Side.White, "e2e4"), Is.EqualTo(Refusal.GameOver));
        }
    }
}
