using System;

namespace RaceLab.Chess
{
    public static class Fen
    {
        public const string Initial = "rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1";

        public static Position Parse(string fen)
        {
            string[] fields = fen.Trim().Split(' ');
            if (fields.Length != 6) throw new FormatException("A FEN has six fields");
            return new Position(ParsePlacement(fields[0]), ParseSide(fields[1]), ParseCastling(fields[2]),
                ParseEnPassant(fields[3]), ParseCount(fields[4], 0), ParseCount(fields[5], 1));
        }

        public static string Write(Position position)
        {
            string enPassant = position.EnPassantTarget == Square.None ? "-" : Square.Name(position.EnPassantTarget);
            return $"{position.Placement()} {(position.SideToMove == Side.White ? 'w' : 'b')} " +
                   $"{CastlingSquares.ToFen(position.Castling)} {enPassant} {position.HalfmoveClock} {position.FullmoveNumber}";
        }

        private static int[] ParsePlacement(string placement)
        {
            string[] ranks = placement.Split('/');
            if (ranks.Length != 8) throw new FormatException("A FEN placement has eight ranks");
            var squares = new int[64];
            for (int i = 0; i < 8; i++)
            {
                int rank = 7 - i;
                int file = 0;
                foreach (char symbol in ranks[i])
                {
                    if (symbol >= '1' && symbol <= '8')
                    {
                        file += symbol - '0';
                        continue;
                    }
                    int piece = Piece.FromFenChar(symbol);
                    if (piece == Piece.None || file > 7) throw new FormatException($"Invalid FEN rank {ranks[i]}");
                    squares[Square.Of(file, rank)] = piece;
                    file++;
                }
                if (file != 8) throw new FormatException($"Invalid FEN rank {ranks[i]}");
            }
            return squares;
        }

        private static Side ParseSide(string field)
        {
            if (field == "w") return Side.White;
            if (field == "b") return Side.Black;
            throw new FormatException("The FEN side to move must be w or b");
        }

        private static CastlingRights ParseCastling(string field)
        {
            if (field == "-") return CastlingRights.None;
            CastlingRights rights = CastlingRights.None;
            foreach (char symbol in field)
            {
                switch (symbol)
                {
                    case 'K': rights |= CastlingRights.WhiteKingside; break;
                    case 'Q': rights |= CastlingRights.WhiteQueenside; break;
                    case 'k': rights |= CastlingRights.BlackKingside; break;
                    case 'q': rights |= CastlingRights.BlackQueenside; break;
                    default: throw new FormatException("Invalid FEN castling rights");
                }
            }
            return rights;
        }

        private static int ParseEnPassant(string field)
        {
            if (field == "-") return Square.None;
            if (field.Length == 2 && Square.TryParse(field, 0, out int square)) return square;
            throw new FormatException("Invalid FEN en passant square");
        }

        private static int ParseCount(string field, int minimum)
        {
            if (int.TryParse(field, out int value) && value >= minimum) return value;
            throw new FormatException("Invalid FEN move counter");
        }
    }
}
