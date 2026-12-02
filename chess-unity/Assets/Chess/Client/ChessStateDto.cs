using System;

namespace RaceLab.Chess.Client
{
    // The fields of a "chess" event that the board shows, in the shape JsonUtility reads.
    [Serializable]
    public sealed class ChessStateDto
    {
        public int seq;
        public string status;
        public string turn;
        public bool inCheck;
        public string[] board = new string[0];
        public string lastMove;
        public string[] history = new string[0];
        public LegalMoveDto[] legalMoves = new LegalMoveDto[0];
        public string drawOffer;
        public bool threefoldClaimable;
        public bool fiftyMoveClaimable;
        public string result;
        public string termination;

        public bool IsActive => status == "active";
    }

    [Serializable]
    public sealed class LegalMoveDto
    {
        public string uci;
        public string from;
        public string to;
        public string promotion;
    }

    [Serializable]
    public sealed class ErrorDto
    {
        public string error;
    }
}
