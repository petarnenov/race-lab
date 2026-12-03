using System.Collections.Generic;
using RaceLab.Chess.Json;

namespace RaceLab.Chess
{
    // The JSON form of a game that GET /state answers and every "chess" event carries.
    public static class ChessStateJson
    {
        public static string Write(ChessGame game, int seq)
        {
            Position position = game.Position;
            var json = new JsonWriter().BeginObject()
                .Field("seq", seq)
                .Field("status", game.IsOver ? "over" : "active")
                .Field("turn", position.SideToMove.Name())
                .Field("fen", Fen.Write(position))
                .Field("moveNumber", position.FullmoveNumber)
                .Field("halfmoveClock", position.HalfmoveClock)
                .Field("repetitionCount", game.RepetitionCount)
                .Field("inCheck", position.IsInCheck());
            WriteBoard(json, position);
            WritePieces(json, "undefendedPieces", position, Attackers.Undefended(position, position.SideToMove));
            WriteHistory(json, game);
            WriteLegalMoves(json, game);
            return json
                .Field("drawOffer", game.DrawOfferBy?.Name())
                .Field("threefoldClaimable", game.CanClaimThreefold)
                .Field("fiftyMoveClaimable", game.CanClaimFiftyMoves)
                .Field("result", game.Result)
                .Field("termination", game.Termination.Name())
                .EndObject()
                .ToString();
        }

        // Eight strings, rank 8 first, file a first; "." is an empty square and letters are FEN pieces.
        private static void WriteBoard(JsonWriter json, Position position)
        {
            json.Key("board").BeginArray();
            for (int rank = 7; rank >= 0; rank--)
            {
                var row = new char[8];
                for (int file = 0; file < 8; file++)
                {
                    int piece = position.PieceAt(Square.Of(file, rank));
                    row[file] = piece == Piece.None ? '.' : Piece.FenChar(piece);
                }
                json.Value(new string(row));
            }
            json.EndArray();
        }

        private static void WriteHistory(JsonWriter json, ChessGame game)
        {
            int count = game.UciMoves.Count;
            json.Field("lastMove", count == 0 ? null : game.UciMoves[count - 1]);
            json.Key("history").BeginArray();
            foreach (string san in game.SanMoves) json.Value(san);
            json.EndArray();
            json.Key("historyUci").BeginArray();
            foreach (string uci in game.UciMoves) json.Value(uci);
            json.EndArray();
        }

        private static void WriteLegalMoves(JsonWriter json, ChessGame game)
        {
            Position position = game.Position;
            json.Key("legalMoves").BeginArray();
            if (!game.IsOver)
            {
                foreach (Move move in position.LegalMoves()) WriteMove(json, game, move);
            }
            json.EndArray();
        }

        // "repetitions" counts the earlier appearances of the position the move leads to. "attackedBy" and
        // "defendedBy" are the enemy and own pieces that attack the moved piece's square after the move.
        private static void WriteMove(JsonWriter json, ChessGame game, Move move)
        {
            Position position = game.Position;
            Position after = position.Play(move);
            Side mover = position.SideToMove;
            string san = San.Of(position, move);
            json.BeginObject()
                .Field("uci", move.Uci)
                .Field("san", san)
                .Field("piece", Piece.TypeName(Piece.TypeOf(position.PieceAt(move.From))))
                .Field("from", Square.Name(move.From))
                .Field("to", Square.Name(move.To))
                .Field("capture", CapturedName(position, move))
                .Field("promotion", move.Promotion == Piece.None ? null : Piece.TypeName(move.Promotion))
                .Field("castle", CastleName(move))
                .Field("check", san.EndsWith("+") || san.EndsWith("#"))
                .Field("mate", san.EndsWith("#"))
                .Field("repetitions", game.TimesSeen(after));
            WritePieces(json, "attackedBy", after, Attackers.Of(after, move.To, mover.Opponent()));
            WritePieces(json, "defendedBy", after, Attackers.Of(after, move.To, mover));
            json.EndObject();
        }

        // Each piece as {"piece":"knight","square":"f3"}.
        private static void WritePieces(JsonWriter json, string key, Position position, IEnumerable<int> squares)
        {
            json.Key(key).BeginArray();
            foreach (int square in squares)
            {
                json.BeginObject()
                    .Field("piece", Piece.TypeName(Piece.TypeOf(position.PieceAt(square))))
                    .Field("square", Square.Name(square))
                    .EndObject();
            }
            json.EndArray();
        }

        private static string CapturedName(Position position, Move move)
        {
            if (move.Kind == MoveKind.EnPassant) return "pawn";
            int captured = position.PieceAt(move.To);
            return captured == Piece.None ? null : Piece.TypeName(Piece.TypeOf(captured));
        }

        private static string CastleName(Move move)
        {
            if (move.Kind == MoveKind.CastleKingside) return "kingside";
            return move.Kind == MoveKind.CastleQueenside ? "queenside" : null;
        }
    }
}
