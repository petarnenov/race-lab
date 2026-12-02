using NUnit.Framework;

namespace RaceLab.Chess.Tests
{
    // Move counts from https://www.chessprogramming.org/Perft_Results; they check the move generator
    // against castling, en passant, promotion, pins and discovered checks.
    public sealed class PerftTests
    {
        [TestCase(Fen.Initial, 1, 20)]
        [TestCase(Fen.Initial, 2, 400)]
        [TestCase(Fen.Initial, 3, 8902)]
        [TestCase(Fen.Initial, 4, 197281)]
        [TestCase("r3k2r/p1ppqpb1/bn2pnp1/3PN3/1p2P3/2N2Q1p/PPPBBPPP/R3K2R w KQkq - 0 1", 3, 97862)]
        [TestCase("8/2p5/3p4/KP5r/1R3p1k/8/4P1P1/8 w - - 0 1", 5, 674624)]
        [TestCase("r3k2r/Pppp1ppp/1b3nbN/nP6/BBP1P3/q4N2/Pp1P2PP/R2Q1RK1 w kq - 0 1", 4, 422333)]
        [TestCase("rnbq1k1r/pp1Pbppp/2p5/8/2B5/8/PPP1NnPP/RNBQK2R w KQ - 1 8", 3, 62379)]
        [TestCase("r4rk1/1pp1qppp/p1np1n2/2b1p1B1/2B1P1b1/P1NP1N2/1PP1QPPP/R4RK1 w - - 0 10", 3, 89890)]
        public void CountsLeafPositions(string fen, int depth, long expected)
        {
            Assert.That(Perft(Fen.Parse(fen), depth), Is.EqualTo(expected));
        }

        private static long Perft(Position position, int depth)
        {
            if (depth == 1) return position.LegalMoves().Count;
            long count = 0;
            foreach (Move move in position.LegalMoves()) count += Perft(position.Play(move), depth - 1);
            return count;
        }
    }
}
