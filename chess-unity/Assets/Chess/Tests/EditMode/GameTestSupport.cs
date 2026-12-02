using NUnit.Framework;

namespace RaceLab.Chess.Tests
{
    internal static class GameTestSupport
    {
        public static ChessGame GameFrom(string fen) => new ChessGame(Fen.Parse(fen));

        // Plays the moves in order, each by the side to move, and fails on the first refused one.
        public static ChessGame PlayAll(this ChessGame game, params string[] moves)
        {
            foreach (string move in moves)
            {
                Refusal refusal = game.Play(game.Position.SideToMove, move);
                Assert.That(refusal, Is.EqualTo(Refusal.None), $"move {move}");
            }
            return game;
        }
    }
}
