using System;

namespace RaceLab.Chess
{
    public enum MoveKind
    {
        Normal,
        DoublePawnPush,
        EnPassant,
        CastleKingside,
        CastleQueenside,
    }

    public readonly struct Move : IEquatable<Move>
    {
        public readonly int From;
        public readonly int To;
        public readonly int Promotion;
        public readonly MoveKind Kind;

        public Move(int from, int to, MoveKind kind = MoveKind.Normal, int promotion = Piece.None)
        {
            From = from;
            To = to;
            Kind = kind;
            Promotion = promotion;
        }

        public bool IsCastle => Kind == MoveKind.CastleKingside || Kind == MoveKind.CastleQueenside;

        public string Uci
        {
            get
            {
                string text = Square.Name(From) + Square.Name(To);
                return Promotion == Piece.None ? text : text + char.ToLowerInvariant(Piece.SanLetter(Promotion));
            }
        }

        public bool Equals(Move other) =>
            From == other.From && To == other.To && Promotion == other.Promotion && Kind == other.Kind;

        public override bool Equals(object obj) => obj is Move other && Equals(other);

        public override int GetHashCode() => (From * 64 + To) * 8 + Promotion;

        public override string ToString() => Uci;
    }
}
