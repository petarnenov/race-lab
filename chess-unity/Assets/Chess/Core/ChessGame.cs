using System.Collections.Generic;

namespace RaceLab.Chess
{
    // One game under the FIDE Laws of Chess. There is no clock, so no rule about time applies.
    public sealed class ChessGame
    {
        private const int FiftyMoveHalfmoves = 100;
        private const int SeventyFiveMoveHalfmoves = 150;
        private const int ClaimableRepetitions = 3;
        private const int AutomaticRepetitions = 5;

        private readonly Dictionary<string, int> repetitions = new Dictionary<string, int>();
        private readonly List<string> uciMoves = new List<string>();
        private readonly List<string> sanMoves = new List<string>();

        public Position Position { get; private set; }
        public Termination Termination { get; private set; } = Termination.None;
        public Side? Winner { get; private set; }
        public Side? DrawOfferBy { get; private set; }

        public ChessGame() : this(Fen.Parse(Fen.Initial)) { }

        public ChessGame(Position start)
        {
            Position = start;
            CountRepetition();
            EndIfAutomatic(false);
        }

        public bool IsOver => Termination != Termination.None;
        public IReadOnlyList<string> UciMoves => uciMoves;
        public IReadOnlyList<string> SanMoves => sanMoves;

        public string Result
        {
            get
            {
                if (!IsOver) return null;
                if (Winner == null) return "1/2-1/2";
                return Winner == Side.White ? "1-0" : "0-1";
            }
        }

        public int RepetitionCount => TimesSeen(Position);

        // How many times the position has been on the board in this game, by the repetition rules of 9.2.2.
        public int TimesSeen(Position position) =>
            repetitions.TryGetValue(position.RepetitionKey(), out int count) ? count : 0;

        public bool CanClaimThreefold => !IsOver && RepetitionCount >= ClaimableRepetitions;

        public bool CanClaimFiftyMoves => !IsOver && Position.HalfmoveClock >= FiftyMoveHalfmoves;

        public Refusal Play(Side side, string uci)
        {
            Refusal refusal = CheckTurn(side);
            if (refusal != Refusal.None) return refusal;
            if (!Position.TryFindLegalMove(uci, out Move move)) return Refusal.IllegalMove;
            Apply(move);
            return Refusal.None;
        }

        // A claim under 9.2 or 9.3 by the player having the move, about the current position or about
        // the position after an intended move. An intended move is played even when the claim fails (9.5).
        public Refusal ClaimDraw(Side side, string intendedUci, out bool accepted)
        {
            accepted = false;
            Refusal refusal = CheckTurn(side);
            if (refusal != Refusal.None) return refusal;
            if (intendedUci == null) return ClaimNow(out accepted);
            if (!Position.TryFindLegalMove(intendedUci, out Move move)) return Refusal.IllegalMove;
            Apply(move);
            accepted = !IsOver && TryEndByClaim();
            return Refusal.None;
        }

        public Refusal Resign(Side side)
        {
            if (IsOver) return Refusal.GameOver;
            End(Termination.Resignation, side.Opponent());
            return Refusal.None;
        }

        public Refusal OfferDraw(Side side)
        {
            if (IsOver) return Refusal.GameOver;
            if (DrawOfferBy != null) return Refusal.DrawAlreadyOffered;
            DrawOfferBy = side;
            return Refusal.None;
        }

        public Refusal AcceptDraw(Side side)
        {
            if (IsOver) return Refusal.GameOver;
            if (DrawOfferBy != side.Opponent()) return Refusal.NoDrawOffer;
            End(Termination.Agreement, null);
            return Refusal.None;
        }

        private Refusal CheckTurn(Side side)
        {
            if (IsOver) return Refusal.GameOver;
            return side == Position.SideToMove ? Refusal.None : Refusal.NotYourTurn;
        }

        private Refusal ClaimNow(out bool accepted)
        {
            accepted = TryEndByClaim();
            return accepted ? Refusal.None : Refusal.NoDrawToClaim;
        }

        private bool TryEndByClaim()
        {
            if (CanClaimThreefold)
            {
                End(Termination.ThreefoldRepetition, null);
                return true;
            }
            if (CanClaimFiftyMoves)
            {
                End(Termination.FiftyMoveRule, null);
                return true;
            }
            return false;
        }

        private void Apply(Move move)
        {
            Side mover = Position.SideToMove;
            sanMoves.Add(San.Of(Position, move));
            uciMoves.Add(move.Uci);
            Position = Position.Play(move);
            // Making a move declines a draw offer of the opponent (9.1.2.3); the mover's own offer stands.
            if (DrawOfferBy == mover.Opponent()) DrawOfferBy = null;
            CountRepetition();
            EndIfAutomatic(true);
        }

        private void CountRepetition()
        {
            string key = Position.RepetitionKey();
            repetitions.TryGetValue(key, out int count);
            repetitions[key] = count + 1;
        }

        // Checkmate and stalemate end the game at once (5.1.1, 5.2.1), then a dead position (5.2.2),
        // then fivefold repetition and the 75-move rule (9.6), which do not apply after checkmate.
        private void EndIfAutomatic(bool afterMove)
        {
            if (Position.LegalMoves().Count == 0)
            {
                if (Position.IsInCheck()) End(Termination.Checkmate, Position.SideToMove.Opponent());
                else End(Termination.Stalemate, null);
                return;
            }
            if (Material.IsInsufficient(Position)) End(Termination.InsufficientMaterial, null);
            else if (afterMove && RepetitionCount >= AutomaticRepetitions) End(Termination.FivefoldRepetition, null);
            else if (Position.HalfmoveClock >= SeventyFiveMoveHalfmoves) End(Termination.SeventyFiveMoveRule, null);
        }

        private void End(Termination termination, Side? winner)
        {
            Termination = termination;
            Winner = winner;
            DrawOfferBy = null;
        }
    }
}
