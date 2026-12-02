using System.Collections.Generic;
using System.Text;

namespace RaceLab.Chess
{
    // An immutable chess position. Play returns a new position.
    public sealed class Position
    {
        private static readonly int[,] KnightSteps =
            { { 1, 2 }, { 2, 1 }, { 2, -1 }, { 1, -2 }, { -1, -2 }, { -2, -1 }, { -2, 1 }, { -1, 2 } };
        private static readonly int[,] KingSteps =
            { { 1, 0 }, { 1, 1 }, { 0, 1 }, { -1, 1 }, { -1, 0 }, { -1, -1 }, { 0, -1 }, { 1, -1 } };
        private static readonly int[,] DiagonalRays = { { 1, 1 }, { 1, -1 }, { -1, 1 }, { -1, -1 } };
        private static readonly int[,] StraightRays = { { 1, 0 }, { -1, 0 }, { 0, 1 }, { 0, -1 } };
        private static readonly int[] PromotionTypes = { Piece.Queen, Piece.Rook, Piece.Bishop, Piece.Knight };

        private readonly int[] squares;
        private List<Move> legalMoves;

        public Side SideToMove { get; }
        public CastlingRights Castling { get; }
        public int EnPassantTarget { get; }
        public int HalfmoveClock { get; }
        public int FullmoveNumber { get; }

        public Position(int[] squares, Side sideToMove, CastlingRights castling, int enPassantTarget,
            int halfmoveClock, int fullmoveNumber)
        {
            this.squares = (int[])squares.Clone();
            SideToMove = sideToMove;
            Castling = castling;
            EnPassantTarget = enPassantTarget;
            HalfmoveClock = halfmoveClock;
            FullmoveNumber = fullmoveNumber;
        }

        public int PieceAt(int square) => squares[square];

        public bool IsInCheck() => IsKingAttacked(SideToMove);

        public IReadOnlyList<Move> LegalMoves()
        {
            if (legalMoves == null) legalMoves = GenerateLegalMoves();
            return legalMoves;
        }

        public bool TryFindLegalMove(string uci, out Move move)
        {
            foreach (Move candidate in LegalMoves())
            {
                if (candidate.Uci == uci)
                {
                    move = candidate;
                    return true;
                }
            }
            move = default;
            return false;
        }

        public Position Play(Move move)
        {
            int[] next = (int[])squares.Clone();
            int moving = next[move.From];
            bool isCapture = next[move.To] != Piece.None || move.Kind == MoveKind.EnPassant;
            next[move.To] = move.Promotion == Piece.None ? moving : Piece.Make(move.Promotion, SideToMove);
            next[move.From] = Piece.None;
            if (move.Kind == MoveKind.EnPassant)
            {
                next[Square.Of(Square.FileOf(move.To), Square.RankOf(move.From))] = Piece.None;
            }
            MoveCastlingRook(next, move);

            CastlingRights castling = Castling & ~CastlingSquares.RightsLostAt(move.From) & ~CastlingSquares.RightsLostAt(move.To);
            int enPassant = move.Kind == MoveKind.DoublePawnPush ? (move.From + move.To) / 2 : Square.None;
            bool resetsClock = isCapture || Piece.TypeOf(moving) == Piece.Pawn;
            int fullmove = SideToMove == Side.Black ? FullmoveNumber + 1 : FullmoveNumber;
            return new Position(next, SideToMove.Opponent(), castling, enPassant,
                resetsClock ? 0 : HalfmoveClock + 1, fullmove);
        }

        // Two positions are the same for repetition when the pieces, the side to move, the castling
        // rights and the possible en passant captures are the same (FIDE Laws, article 9.2.2).
        public string RepetitionKey()
        {
            var key = new StringBuilder(Placement());
            key.Append(' ').Append(SideToMove == Side.White ? 'w' : 'b');
            key.Append(' ').Append(CastlingSquares.ToFen(Castling));
            key.Append(' ').Append(HasLegalEnPassant() ? Square.Name(EnPassantTarget) : "-");
            return key.ToString();
        }

        public string Placement()
        {
            var text = new StringBuilder();
            for (int rank = 7; rank >= 0; rank--)
            {
                int empty = 0;
                for (int file = 0; file < 8; file++)
                {
                    int piece = squares[Square.Of(file, rank)];
                    if (piece == Piece.None)
                    {
                        empty++;
                        continue;
                    }
                    if (empty > 0) text.Append(empty);
                    empty = 0;
                    text.Append(Piece.FenChar(piece));
                }
                if (empty > 0) text.Append(empty);
                if (rank > 0) text.Append('/');
            }
            return text.ToString();
        }

        public bool IsSquareAttacked(int square, Side attacker)
        {
            int file = Square.FileOf(square);
            int rank = Square.RankOf(square);
            int pawnRank = attacker == Side.White ? rank - 1 : rank + 1;
            if (HasPieceAt(file - 1, pawnRank, Piece.Make(Piece.Pawn, attacker)) ||
                HasPieceAt(file + 1, pawnRank, Piece.Make(Piece.Pawn, attacker)))
            {
                return true;
            }
            if (AnyStepHolds(file, rank, KnightSteps, Piece.Make(Piece.Knight, attacker))) return true;
            if (AnyStepHolds(file, rank, KingSteps, Piece.Make(Piece.King, attacker))) return true;
            return AnyRayHits(file, rank, DiagonalRays, attacker, Piece.Bishop) ||
                   AnyRayHits(file, rank, StraightRays, attacker, Piece.Rook);
        }

        private bool HasPieceAt(int file, int rank, int piece) =>
            Square.IsOnBoard(file, rank) && squares[Square.Of(file, rank)] == piece;

        private bool AnyStepHolds(int file, int rank, int[,] steps, int piece)
        {
            for (int i = 0; i < steps.GetLength(0); i++)
            {
                if (HasPieceAt(file + steps[i, 0], rank + steps[i, 1], piece)) return true;
            }
            return false;
        }

        private bool AnyRayHits(int file, int rank, int[,] rays, Side attacker, int sliderType)
        {
            for (int i = 0; i < rays.GetLength(0); i++)
            {
                int piece = FirstPieceOnRay(file, rank, rays[i, 0], rays[i, 1]);
                if (piece == Piece.None || !Piece.BelongsTo(piece, attacker)) continue;
                int type = Piece.TypeOf(piece);
                if (type == sliderType || type == Piece.Queen) return true;
            }
            return false;
        }

        private int FirstPieceOnRay(int file, int rank, int fileStep, int rankStep)
        {
            for (int f = file + fileStep, r = rank + rankStep; Square.IsOnBoard(f, r); f += fileStep, r += rankStep)
            {
                int piece = squares[Square.Of(f, r)];
                if (piece != Piece.None) return piece;
            }
            return Piece.None;
        }

        private int KingSquare(Side side)
        {
            int king = Piece.Make(Piece.King, side);
            for (int square = 0; square < 64; square++)
            {
                if (squares[square] == king) return square;
            }
            return Square.None;
        }

        private bool IsKingAttacked(Side side)
        {
            int king = KingSquare(side);
            return king != Square.None && IsSquareAttacked(king, side.Opponent());
        }

        private bool HasLegalEnPassant()
        {
            if (EnPassantTarget == Square.None) return false;
            foreach (Move move in LegalMoves())
            {
                if (move.Kind == MoveKind.EnPassant) return true;
            }
            return false;
        }

        private static void MoveCastlingRook(int[] board, Move move)
        {
            if (!move.IsCastle) return;
            int rank = Square.RankOf(move.From);
            bool kingside = move.Kind == MoveKind.CastleKingside;
            int rookFrom = Square.Of(kingside ? 7 : 0, rank);
            int rookTo = Square.Of(kingside ? 5 : 3, rank);
            board[rookTo] = board[rookFrom];
            board[rookFrom] = Piece.None;
        }

        private List<Move> GenerateLegalMoves()
        {
            var legal = new List<Move>();
            foreach (Move move in GeneratePseudoLegalMoves())
            {
                if (!Play(move).IsKingAttacked(SideToMove)) legal.Add(move);
            }
            return legal;
        }

        private List<Move> GeneratePseudoLegalMoves()
        {
            var moves = new List<Move>();
            for (int square = 0; square < 64; square++)
            {
                int piece = squares[square];
                if (piece == Piece.None || !Piece.BelongsTo(piece, SideToMove)) continue;
                switch (Piece.TypeOf(piece))
                {
                    case Piece.Pawn: AddPawnMoves(moves, square); break;
                    case Piece.Knight: AddStepMoves(moves, square, KnightSteps); break;
                    case Piece.Bishop: AddRayMoves(moves, square, DiagonalRays); break;
                    case Piece.Rook: AddRayMoves(moves, square, StraightRays); break;
                    case Piece.Queen:
                        AddRayMoves(moves, square, DiagonalRays);
                        AddRayMoves(moves, square, StraightRays);
                        break;
                    case Piece.King:
                        AddStepMoves(moves, square, KingSteps);
                        AddCastlingMoves(moves, square);
                        break;
                }
            }
            return moves;
        }

        private bool IsEnemyOrEmpty(int square) =>
            squares[square] == Piece.None || !Piece.BelongsTo(squares[square], SideToMove);

        private void AddStepMoves(List<Move> moves, int from, int[,] steps)
        {
            int file = Square.FileOf(from);
            int rank = Square.RankOf(from);
            for (int i = 0; i < steps.GetLength(0); i++)
            {
                int f = file + steps[i, 0];
                int r = rank + steps[i, 1];
                if (Square.IsOnBoard(f, r) && IsEnemyOrEmpty(Square.Of(f, r))) moves.Add(new Move(from, Square.Of(f, r)));
            }
        }

        private void AddRayMoves(List<Move> moves, int from, int[,] rays)
        {
            int file = Square.FileOf(from);
            int rank = Square.RankOf(from);
            for (int i = 0; i < rays.GetLength(0); i++)
            {
                for (int f = file + rays[i, 0], r = rank + rays[i, 1]; Square.IsOnBoard(f, r); f += rays[i, 0], r += rays[i, 1])
                {
                    int to = Square.Of(f, r);
                    if (squares[to] == Piece.None)
                    {
                        moves.Add(new Move(from, to));
                        continue;
                    }
                    if (!Piece.BelongsTo(squares[to], SideToMove)) moves.Add(new Move(from, to));
                    break;
                }
            }
        }

        private void AddPawnMoves(List<Move> moves, int from)
        {
            int forward = SideToMove == Side.White ? 1 : -1;
            int startRank = SideToMove == Side.White ? 1 : 6;
            int file = Square.FileOf(from);
            int rank = Square.RankOf(from);
            int oneAhead = Square.Of(file, rank + forward);
            if (squares[oneAhead] == Piece.None)
            {
                AddPawnMove(moves, from, oneAhead, MoveKind.Normal);
                int twoAhead = Square.Of(file, rank + 2 * forward);
                if (rank == startRank && squares[twoAhead] == Piece.None)
                {
                    moves.Add(new Move(from, twoAhead, MoveKind.DoublePawnPush));
                }
            }
            foreach (int side in new[] { -1, 1 })
            {
                if (!Square.IsOnBoard(file + side, rank + forward)) continue;
                int target = Square.Of(file + side, rank + forward);
                int occupant = squares[target];
                if (occupant != Piece.None && !Piece.BelongsTo(occupant, SideToMove))
                {
                    AddPawnMove(moves, from, target, MoveKind.Normal);
                }
                else if (target == EnPassantTarget)
                {
                    moves.Add(new Move(from, target, MoveKind.EnPassant));
                }
            }
        }

        private static void AddPawnMove(List<Move> moves, int from, int to, MoveKind kind)
        {
            int lastRank = Square.RankOf(to);
            if (lastRank != 0 && lastRank != 7)
            {
                moves.Add(new Move(from, to, kind));
                return;
            }
            foreach (int type in PromotionTypes) moves.Add(new Move(from, to, kind, type));
        }

        private void AddCastlingMoves(List<Move> moves, int kingSquare)
        {
            bool white = SideToMove == Side.White;
            int rank = white ? 0 : 7;
            if (kingSquare != Square.Of(4, rank)) return;
            Side enemy = SideToMove.Opponent();
            if (IsSquareAttacked(kingSquare, enemy)) return;
            CastlingRights kingside = white ? CastlingRights.WhiteKingside : CastlingRights.BlackKingside;
            CastlingRights queenside = white ? CastlingRights.WhiteQueenside : CastlingRights.BlackQueenside;
            int rook = Piece.Make(Piece.Rook, SideToMove);
            if ((Castling & kingside) != 0 && squares[Square.Of(7, rank)] == rook &&
                AreEmpty(rank, 5, 6) && !AreAttacked(rank, enemy, 5, 6))
            {
                moves.Add(new Move(kingSquare, Square.Of(6, rank), MoveKind.CastleKingside));
            }
            if ((Castling & queenside) != 0 && squares[Square.Of(0, rank)] == rook &&
                AreEmpty(rank, 1, 2, 3) && !AreAttacked(rank, enemy, 2, 3))
            {
                moves.Add(new Move(kingSquare, Square.Of(2, rank), MoveKind.CastleQueenside));
            }
        }

        private bool AreEmpty(int rank, params int[] files)
        {
            foreach (int file in files)
            {
                if (squares[Square.Of(file, rank)] != Piece.None) return false;
            }
            return true;
        }

        private bool AreAttacked(int rank, Side attacker, params int[] files)
        {
            foreach (int file in files)
            {
                if (IsSquareAttacked(Square.Of(file, rank), attacker)) return true;
            }
            return false;
        }
    }
}
