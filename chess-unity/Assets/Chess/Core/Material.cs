namespace RaceLab.Chess
{
    public static class Material
    {
        // A dead position by material: no sequence of legal moves can end in checkmate (FIDE Laws, 5.2.2).
        // Covered: king against king, king and one minor piece against king, and positions whose only
        // pieces besides the kings are bishops standing on squares of one colour.
        public static bool IsInsufficient(Position position)
        {
            int minorPieces = 0;
            int lightBishops = 0;
            int darkBishops = 0;
            for (int square = 0; square < 64; square++)
            {
                int type = Piece.TypeOf(position.PieceAt(square));
                switch (type)
                {
                    case Piece.None:
                    case Piece.King:
                        continue;
                    case Piece.Knight:
                        minorPieces++;
                        continue;
                    case Piece.Bishop:
                        minorPieces++;
                        if (Square.IsLight(square)) lightBishops++;
                        else darkBishops++;
                        continue;
                    default:
                        return false;
                }
            }
            if (minorPieces <= 1) return true;
            bool onlyBishops = lightBishops + darkBishops == minorPieces;
            return onlyBishops && (lightBishops == 0 || darkBishops == 0);
        }
    }
}
