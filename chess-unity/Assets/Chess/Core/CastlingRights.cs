using System;

namespace RaceLab.Chess
{
    [Flags]
    public enum CastlingRights
    {
        None = 0,
        WhiteKingside = 1,
        WhiteQueenside = 2,
        BlackKingside = 4,
        BlackQueenside = 8,
        All = WhiteKingside | WhiteQueenside | BlackKingside | BlackQueenside,
    }

    public static class CastlingSquares
    {
        // Moving from or capturing on one of these squares removes the rights listed for it.
        public static CastlingRights RightsLostAt(int square)
        {
            switch (square)
            {
                case 4: return CastlingRights.WhiteKingside | CastlingRights.WhiteQueenside;
                case 7: return CastlingRights.WhiteKingside;
                case 0: return CastlingRights.WhiteQueenside;
                case 60: return CastlingRights.BlackKingside | CastlingRights.BlackQueenside;
                case 63: return CastlingRights.BlackKingside;
                case 56: return CastlingRights.BlackQueenside;
                default: return CastlingRights.None;
            }
        }

        public static string ToFen(CastlingRights rights)
        {
            if (rights == CastlingRights.None) return "-";
            string text = "";
            if ((rights & CastlingRights.WhiteKingside) != 0) text += "K";
            if ((rights & CastlingRights.WhiteQueenside) != 0) text += "Q";
            if ((rights & CastlingRights.BlackKingside) != 0) text += "k";
            if ((rights & CastlingRights.BlackQueenside) != 0) text += "q";
            return text;
        }
    }
}
