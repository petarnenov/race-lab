using NUnit.Framework;

namespace RaceLab.Chess.Tests
{
    public sealed class SanTests
    {
        [TestCase(Fen.Initial, "g1f3", "Nf3")]
        [TestCase(Fen.Initial, "e2e4", "e4")]
        [TestCase("4k3/8/8/8/8/8/8/R3K2R w KQ - 0 1", "e1g1", "O-O")]
        [TestCase("4k3/8/8/8/8/8/8/R3K2R w KQ - 0 1", "e1c1", "O-O-O")]
        [TestCase("4k3/8/8/8/8/8/8/R4RK1 w - - 0 1", "a1d1", "Rad1")]
        [TestCase("4k3/8/8/N7/8/8/8/N3K3 w - - 0 1", "a1b3", "N1b3")]
        [TestCase("4k3/8/8/8/8/2N1N3/8/2N1K3 w - - 0 1", "c3d5", "Ncd5")]
        [TestCase("4k3/8/8/8/8/Q7/8/Q1Q1K3 w - - 0 1", "a1b2", "Qa1b2")]
        [TestCase("k7/8/8/8/8/2N1N3/8/2N1K3 w - - 0 1", "c3b5", "Nb5")]
        [TestCase("1n2k3/P7/8/8/8/8/8/4K3 w - - 0 1", "a7b8q", "axb8=Q+")]
        [TestCase("4k3/8/8/3pP3/8/8/8/4K3 w - d6 0 1", "e5d6", "exd6")]
        [TestCase("rnbqkbnr/pppp1ppp/8/4p3/6P1/5P2/PPPPP2P/RNBQKBNR b KQkq - 0 2", "d8h4", "Qh4#")]
        public void WritesStandardAlgebraicNotation(string fen, string uci, string expected)
        {
            Position position = Fen.Parse(fen);
            Assert.That(position.TryFindLegalMove(uci, out Move move), Is.True);
            Assert.That(San.Of(position, move), Is.EqualTo(expected));
        }
    }
}
