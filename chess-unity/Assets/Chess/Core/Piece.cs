namespace RaceLab.Chess
{
    // A piece is a signed int: the magnitude is its type, positive for white and negative for black.
    public static class Piece
    {
        public const int None = 0;
        public const int Pawn = 1;
        public const int Knight = 2;
        public const int Bishop = 3;
        public const int Rook = 4;
        public const int Queen = 5;
        public const int King = 6;

        private const string FenLetters = ".pnbrqk";
        private static readonly string[] TypeNames = { "none", "pawn", "knight", "bishop", "rook", "queen", "king" };

        public static int Make(int type, Side side) => side == Side.White ? type : -type;

        public static int TypeOf(int piece) => piece < 0 ? -piece : piece;

        public static bool BelongsTo(int piece, Side side) => side == Side.White ? piece > 0 : piece < 0;

        public static Side SideOf(int piece) => piece > 0 ? Side.White : Side.Black;

        public static string TypeName(int type) => TypeNames[type];

        public static char FenChar(int piece)
        {
            char letter = FenLetters[TypeOf(piece)];
            return piece > 0 ? char.ToUpperInvariant(letter) : letter;
        }

        public static int FromFenChar(char letter)
        {
            int type = FenLetters.IndexOf(char.ToLowerInvariant(letter));
            if (type <= 0) return None;
            return char.IsUpper(letter) ? type : -type;
        }

        public static char SanLetter(int type) => " PNBRQK"[type];

        public static int PromotionFromLetter(char letter)
        {
            switch (letter)
            {
                case 'q': return Queen;
                case 'r': return Rook;
                case 'b': return Bishop;
                case 'n': return Knight;
                default: return None;
            }
        }
    }
}
