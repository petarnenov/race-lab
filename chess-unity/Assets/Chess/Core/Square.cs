namespace RaceLab.Chess
{
    // Squares run from 0 (a1) to 63 (h8): index = rank * 8 + file.
    public static class Square
    {
        public const int None = -1;

        public static int Of(int file, int rank) => rank * 8 + file;

        public static int FileOf(int square) => square % 8;

        public static int RankOf(int square) => square / 8;

        public static bool IsOnBoard(int file, int rank) => file >= 0 && file < 8 && rank >= 0 && rank < 8;

        public static bool IsLight(int square) => (FileOf(square) + RankOf(square)) % 2 == 1;

        public static string Name(int square) => $"{(char)('a' + FileOf(square))}{(char)('1' + RankOf(square))}";

        public static bool TryParse(string text, int start, out int square)
        {
            square = None;
            if (text == null || text.Length < start + 2) return false;
            int file = text[start] - 'a';
            int rank = text[start + 1] - '1';
            if (!IsOnBoard(file, rank)) return false;
            square = Of(file, rank);
            return true;
        }
    }
}
