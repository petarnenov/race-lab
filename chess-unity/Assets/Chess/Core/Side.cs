namespace RaceLab.Chess
{
    public enum Side
    {
        White = 0,
        Black = 1,
    }

    public static class Sides
    {
        public static Side Opponent(this Side side) => side == Side.White ? Side.Black : Side.White;

        public static string Name(this Side side) => side == Side.White ? "white" : "black";

        public static bool TryParse(string text, out Side side)
        {
            side = Side.White;
            if (text == "white") return true;
            if (text != "black") return false;
            side = Side.Black;
            return true;
        }
    }
}
