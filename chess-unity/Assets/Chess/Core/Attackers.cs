using System.Collections.Generic;

namespace RaceLab.Chess
{
    // Finds the pieces of one side that attack a square: the pieces that could capture on it, or defend
    // it when it holds a piece of their own side. Pins and checks are not considered.
    public static class Attackers
    {
        private static readonly int[,] KnightSteps =
            { { 1, 2 }, { 2, 1 }, { 2, -1 }, { 1, -2 }, { -1, -2 }, { -2, -1 }, { -2, 1 }, { -1, 2 } };
        private static readonly int[,] KingSteps =
            { { 1, 0 }, { 1, 1 }, { 0, 1 }, { -1, 1 }, { -1, 0 }, { -1, -1 }, { 0, -1 }, { 1, -1 } };
        private static readonly int[,] DiagonalRays = { { 1, 1 }, { 1, -1 }, { -1, 1 }, { -1, -1 } };
        private static readonly int[,] StraightRays = { { 1, 0 }, { -1, 0 }, { 0, 1 }, { 0, -1 } };

        // The squares of the side's pieces that attack the square, cheapest piece type first.
        public static List<int> Of(Position position, int square, Side side)
        {
            var found = new List<int>();
            int file = Square.FileOf(square);
            int rank = Square.RankOf(square);
            int pawnRank = side == Side.White ? rank - 1 : rank + 1;
            AddIfHolds(found, position, file - 1, pawnRank, Piece.Make(Piece.Pawn, side));
            AddIfHolds(found, position, file + 1, pawnRank, Piece.Make(Piece.Pawn, side));
            AddSteps(found, position, file, rank, KnightSteps, Piece.Make(Piece.Knight, side));
            AddRays(found, position, file, rank, DiagonalRays, side, Piece.Bishop);
            AddRays(found, position, file, rank, StraightRays, side, Piece.Rook);
            AddSteps(found, position, file, rank, KingSteps, Piece.Make(Piece.King, side));
            found.Sort((a, b) => CheaperFirst(position, a, b));
            return found;
        }

        // The squares of the side's pieces, the king left out, that the opponent attacks and the side
        // does not defend.
        public static List<int> Undefended(Position position, Side side)
        {
            var found = new List<int>();
            for (int square = 0; square < 64; square++)
            {
                int piece = position.PieceAt(square);
                if (piece == Piece.None || !Piece.BelongsTo(piece, side) || Piece.TypeOf(piece) == Piece.King) continue;
                if (Of(position, square, side.Opponent()).Count > 0 && Of(position, square, side).Count == 0) found.Add(square);
            }
            return found;
        }

        private static int CheaperFirst(Position position, int a, int b)
        {
            int byType = Piece.TypeOf(position.PieceAt(a)).CompareTo(Piece.TypeOf(position.PieceAt(b)));
            return byType != 0 ? byType : a.CompareTo(b);
        }

        private static void AddIfHolds(List<int> found, Position position, int file, int rank, int piece)
        {
            if (Square.IsOnBoard(file, rank) && position.PieceAt(Square.Of(file, rank)) == piece) found.Add(Square.Of(file, rank));
        }

        private static void AddSteps(List<int> found, Position position, int file, int rank, int[,] steps, int piece)
        {
            for (int i = 0; i < steps.GetLength(0); i++) AddIfHolds(found, position, file + steps[i, 0], rank + steps[i, 1], piece);
        }

        private static void AddRays(List<int> found, Position position, int file, int rank, int[,] rays, Side side, int sliderType)
        {
            for (int i = 0; i < rays.GetLength(0); i++)
            {
                for (int f = file + rays[i, 0], r = rank + rays[i, 1]; Square.IsOnBoard(f, r); f += rays[i, 0], r += rays[i, 1])
                {
                    int piece = position.PieceAt(Square.Of(f, r));
                    if (piece == Piece.None) continue;
                    int type = Piece.TypeOf(piece);
                    if (Piece.BelongsTo(piece, side) && (type == sliderType || type == Piece.Queen)) found.Add(Square.Of(f, r));
                    break;
                }
            }
        }
    }
}
