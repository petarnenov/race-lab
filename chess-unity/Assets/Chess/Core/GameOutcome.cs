namespace RaceLab.Chess
{
    public enum Termination
    {
        None,
        Checkmate,
        Stalemate,
        InsufficientMaterial,
        FivefoldRepetition,
        SeventyFiveMoveRule,
        ThreefoldRepetition,
        FiftyMoveRule,
        Resignation,
        Agreement,
    }

    public static class Terminations
    {
        public static string Name(this Termination termination)
        {
            switch (termination)
            {
                case Termination.Checkmate: return "checkmate";
                case Termination.Stalemate: return "stalemate";
                case Termination.InsufficientMaterial: return "insufficient-material";
                case Termination.FivefoldRepetition: return "fivefold-repetition";
                case Termination.SeventyFiveMoveRule: return "seventy-five-move-rule";
                case Termination.ThreefoldRepetition: return "threefold-repetition";
                case Termination.FiftyMoveRule: return "fifty-move-rule";
                case Termination.Resignation: return "resignation";
                case Termination.Agreement: return "agreement";
                default: return null;
            }
        }
    }

    // Why a request did not change the game. The API turns each one into an error name.
    public enum Refusal
    {
        None,
        GameOver,
        NotYourTurn,
        IllegalMove,
        NoDrawToClaim,
        NoDrawOffer,
        DrawAlreadyOffered,
    }
}
