using NUnit.Framework;

namespace RaceLab.Chess.Tests
{
    public sealed class DrawTests
    {
        private static readonly string[] KnightDance = { "g1f3", "g8f6", "f3g1", "f6g8" };

        [Test]
        public void TimesSeenCountsEveryAppearanceOfAPosition()
        {
            var game = new ChessGame();
            Position start = game.Position;
            Assert.That(game.TimesSeen(start), Is.EqualTo(1));
            game.PlayAll(KnightDance);
            Assert.That(game.TimesSeen(start), Is.EqualTo(2));
            Assert.That(game.RepetitionCount, Is.EqualTo(2));
        }

        [Test]
        public void TheThirdRepetitionCanBeClaimedByThePlayerToMove()
        {
            var game = new ChessGame().PlayAll(KnightDance).PlayAll(KnightDance);
            Assert.That(game.CanClaimThreefold, Is.True);
            Assert.That(game.ClaimDraw(Side.Black, null, out _), Is.EqualTo(Refusal.NotYourTurn));
            Assert.That(game.ClaimDraw(Side.White, null, out bool accepted), Is.EqualTo(Refusal.None));
            Assert.That(accepted, Is.True);
            Assert.That(game.Termination, Is.EqualTo(Termination.ThreefoldRepetition));
        }

        [Test]
        public void AClaimWithoutRepetitionIsRefusedAndChangesNothing()
        {
            var game = new ChessGame().PlayAll(KnightDance);
            Assert.That(game.ClaimDraw(Side.White, null, out bool accepted), Is.EqualTo(Refusal.NoDrawToClaim));
            Assert.That(accepted, Is.False);
            Assert.That(game.IsOver, Is.False);
        }

        [Test]
        public void AClaimWithAnIntendedMoveCountsThePositionAfterIt()
        {
            var game = new ChessGame().PlayAll(KnightDance).PlayAll("g1f3", "g8f6", "f3g1");
            Assert.That(game.ClaimDraw(Side.Black, "f6g8", out bool accepted), Is.EqualTo(Refusal.None));
            Assert.That(accepted, Is.True);
            Assert.That(game.Termination, Is.EqualTo(Termination.ThreefoldRepetition));
        }

        [Test]
        public void AFailedClaimWithAnIntendedMoveStillPlaysTheMove()
        {
            var game = new ChessGame();
            Assert.That(game.ClaimDraw(Side.White, "e2e4", out bool accepted), Is.EqualTo(Refusal.None));
            Assert.That(accepted, Is.False);
            Assert.That(game.UciMoves, Is.EqualTo(new[] { "e2e4" }));
        }

        [Test]
        public void FiftyMovesWithoutCaptureOrPawnMoveCanBeClaimed()
        {
            var game = GameTestSupport.GameFrom("4k3/8/8/8/8/8/8/R3K3 w - - 99 60");
            Assert.That(game.CanClaimFiftyMoves, Is.False);
            game.PlayAll("a1a2");
            Assert.That(game.ClaimDraw(Side.Black, null, out bool accepted), Is.EqualTo(Refusal.None));
            Assert.That(game.Termination, Is.EqualTo(Termination.FiftyMoveRule));
        }

        [Test]
        public void AnEnPassantSquareCountsForRepetitionOnlyWhenACaptureIsPossible()
        {
            Assert.That(PlayOn("4k3/8/8/8/8/8/4P3/4K3 w - - 0 1", "e2e4").RepetitionKey(), Does.EndWith(" -"));
            Assert.That(PlayOn("4k3/8/8/8/3p4/8/4P3/4K3 w - - 0 1", "e2e4").RepetitionKey(), Does.EndWith(" e3"));
        }

        private static Position PlayOn(string fen, string uci)
        {
            Position position = Fen.Parse(fen);
            Assert.That(position.TryFindLegalMove(uci, out Move move), Is.True);
            return position.Play(move);
        }

        [Test]
        public void AnOfferIsAcceptedOnlyByTheOpponent()
        {
            var game = new ChessGame();
            Assert.That(game.OfferDraw(Side.White), Is.EqualTo(Refusal.None));
            Assert.That(game.AcceptDraw(Side.White), Is.EqualTo(Refusal.NoDrawOffer));
            Assert.That(game.AcceptDraw(Side.Black), Is.EqualTo(Refusal.None));
            Assert.That(game.Termination, Is.EqualTo(Termination.Agreement));
        }

        [Test]
        public void TheOpponentsMoveDeclinesTheOffer()
        {
            var game = new ChessGame();
            game.OfferDraw(Side.White);
            game.PlayAll("e2e4");
            Assert.That(game.DrawOfferBy, Is.EqualTo(Side.White));
            game.PlayAll("e7e5");
            Assert.That(game.DrawOfferBy, Is.Null);
            Assert.That(game.AcceptDraw(Side.Black), Is.EqualTo(Refusal.NoDrawOffer));
        }
    }
}
