using System.Collections.Generic;

namespace RaceLab.Chess
{
    // Standard algebraic notation (FIDE Laws, appendix C).
    public static class San
    {
        public static string Of(Position position, Move move)
        {
            string text = move.IsCastle ? CastleText(move) : PieceMoveText(position, move);
            Position after = position.Play(move);
            if (!after.IsInCheck()) return text;
            return text + (after.LegalMoves().Count == 0 ? "#" : "+");
        }

        private static string CastleText(Move move) => move.Kind == MoveKind.CastleKingside ? "O-O" : "O-O-O";

        private static string PieceMoveText(Position position, Move move)
        {
            int type = Piece.TypeOf(position.PieceAt(move.From));
            bool capture = position.PieceAt(move.To) != Piece.None || move.Kind == MoveKind.EnPassant;
            string destination = Square.Name(move.To);
            if (type == Piece.Pawn)
            {
                string pawn = capture ? $"{Square.Name(move.From)[0]}x{destination}" : destination;
                return move.Promotion == Piece.None ? pawn : $"{pawn}={Piece.SanLetter(move.Promotion)}";
            }
            return $"{Piece.SanLetter(type)}{Disambiguation(position, move, type)}{(capture ? "x" : "")}{destination}";
        }

        private static string Disambiguation(Position position, Move move, int type)
        {
            List<int> rivals = RivalOrigins(position, move, type);
            if (rivals.Count == 0) return "";
            bool fileIsUnique = rivals.TrueForAll(from => Square.FileOf(from) != Square.FileOf(move.From));
            if (fileIsUnique) return Square.Name(move.From).Substring(0, 1);
            bool rankIsUnique = rivals.TrueForAll(from => Square.RankOf(from) != Square.RankOf(move.From));
            if (rankIsUnique) return Square.Name(move.From).Substring(1, 1);
            return Square.Name(move.From);
        }

        private static List<int> RivalOrigins(Position position, Move move, int type)
        {
            var origins = new List<int>();
            foreach (Move other in position.LegalMoves())
            {
                if (other.To == move.To && other.From != move.From && Piece.TypeOf(position.PieceAt(other.From)) == type)
                {
                    origins.Add(other.From);
                }
            }
            return origins;
        }
    }
}
