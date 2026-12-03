using System.Collections.Generic;
using System.Linq;
using NUnit.Framework;

namespace RaceLab.Chess.Tests
{
    public sealed class AttackersTests
    {
        // A white knight on e4 attacked by the black pawn on d5 and the black rook on e8, defended by the white rook on e1.
        private const string KnightInTheMiddle = "4r1k1/8/8/3p4/4N3/8/8/4R1K1 w - - 0 1";

        private static string[] Names(IEnumerable<int> squares) => squares.Select(Square.Name).ToArray();

        private static int At(string name)
        {
            Square.TryParse(name, 0, out int square);
            return square;
        }

        [Test]
        public void TheAttackersOfASquareAreFoundCheapestFirst()
        {
            Position position = Fen.Parse(KnightInTheMiddle);
            Assert.That(Names(Attackers.Of(position, At("e4"), Side.Black)), Is.EqualTo(new[] { "d5", "e8" }));
            Assert.That(Names(Attackers.Of(position, At("e4"), Side.White)), Is.EqualTo(new[] { "e1" }));
        }

        [Test]
        public void APieceInTheWayBlocksARay()
        {
            Position position = Fen.Parse("4r1k1/8/4p3/8/4N3/8/8/4R1K1 w - - 0 1");
            Assert.That(Attackers.Of(position, At("e4"), Side.Black), Is.Empty);
        }

        [Test]
        public void KnightsKingsAndQueensAttackTooAndPawnsOnlyDiagonallyForward()
        {
            Position position = Fen.Parse("8/8/2n5/3pp3/3Pq3/3K4/8/7k w - - 0 1");
            Assert.That(Names(Attackers.Of(position, At("d4"), Side.Black)), Is.EqualTo(new[] { "e5", "c6", "e4" }));
            Assert.That(Names(Attackers.Of(position, At("d4"), Side.White)), Is.EqualTo(new[] { "d3" }));
        }

        [Test]
        public void AnAttackedPieceWithNoDefenderIsUndefendedButTheKingIsNotListed()
        {
            Position position = Fen.Parse("4k3/8/8/3p4/2N5/8/8/4K3 w - - 0 1");
            Assert.That(Names(Attackers.Undefended(position, Side.White)), Is.EqualTo(new[] { "c4" }));
            Assert.That(Attackers.Undefended(position, Side.Black), Is.Empty);
            Assert.That(Attackers.Undefended(Fen.Parse(KnightInTheMiddle), Side.White), Is.Empty);
        }

        [Test]
        public void EachMoveTellsWhoAttacksAndDefendsItsSquareAfterIt()
        {
            string state = ChessStateJson.Write(GameTestSupport.GameFrom("4r1k1/8/8/3p4/8/5N2/8/4R1K1 w - - 0 1"), 1);
            Assert.That(state, Does.Contain(
                "\"uci\":\"f3e5\",\"san\":\"Ne5\",\"piece\":\"knight\",\"from\":\"f3\",\"to\":\"e5\",\"capture\":null," +
                "\"promotion\":null,\"castle\":null,\"check\":false,\"mate\":false,\"repetitions\":0," +
                "\"attackedBy\":[{\"piece\":\"rook\",\"square\":\"e8\"}],\"defendedBy\":[{\"piece\":\"rook\",\"square\":\"e1\"}]}"));
        }

        [Test]
        public void TheStateListsTheUndefendedAttackedPiecesOfTheSideToMove()
        {
            string state = ChessStateJson.Write(GameTestSupport.GameFrom("4k3/8/8/3p4/2N5/8/8/4K3 w - - 0 1"), 1);
            Assert.That(state, Does.Contain("\"undefendedPieces\":[{\"piece\":\"knight\",\"square\":\"c4\"}]"));
        }
    }
}
