using System;
using System.Collections.Generic;
using RaceLab.Chess.Json;

namespace RaceLab.Chess
{
    public readonly struct ApiResponse
    {
        public readonly int Status;
        public readonly string Json;

        public ApiResponse(int status, string json)
        {
            Status = status;
            Json = json;
        }
    }

    // The HTTP API of the chess engine without the transport: a method, a path and a body go in,
    // a status and a JSON body come out. Calls may come from several threads.
    public sealed class ChessApi
    {
        private readonly object gate = new object();
        private ChessGame game = new ChessGame();
        private readonly List<Action<string>> listeners = new List<Action<string>>();
        private int seq = 1;

        // The listener gets the current state at once and then the state after every change, in order.
        public void Subscribe(Action<string> listener)
        {
            lock (gate)
            {
                listeners.Add(listener);
                listener(ChessStateJson.Write(game, seq));
            }
        }

        public void Unsubscribe(Action<string> listener)
        {
            lock (gate) listeners.Remove(listener);
        }

        public string StateJson()
        {
            lock (gate) return ChessStateJson.Write(game, seq);
        }

        public ApiResponse Handle(string method, string path, string body)
        {
            lock (gate)
            {
                if (method == "GET" && path == "/state") return Ok(ChessStateJson.Write(game, seq));
                if (method != "POST") return Error(404, "not-found");
                switch (path)
                {
                    case "/game": return NewGame();
                    case "/move": return WithRequest(body, true, (side, move) => Changed(game.Play(side, move)));
                    case "/claim-draw": return WithRequest(body, false, ClaimDraw);
                    case "/resign": return WithRequest(body, false, (side, move) => Changed(game.Resign(side)));
                    case "/offer-draw": return WithRequest(body, false, (side, move) => Changed(game.OfferDraw(side)));
                    case "/accept-draw": return WithRequest(body, false, (side, move) => Changed(game.AcceptDraw(side)));
                    default: return Error(404, "not-found");
                }
            }
        }

        private ApiResponse NewGame()
        {
            game = new ChessGame();
            return Changed(Refusal.None);
        }

        private ApiResponse ClaimDraw(Side side, string move)
        {
            int before = game.UciMoves.Count;
            Refusal refusal = game.ClaimDraw(side, move, out bool accepted);
            if (refusal != Refusal.None) return RefusalResponse(refusal);
            if (game.UciMoves.Count != before || accepted) Publish();
            return Ok(new JsonWriter().BeginObject()
                .Field("claim", accepted ? "accepted" : "rejected")
                .Key("state").RawValue(ChessStateJson.Write(game, seq))
                .EndObject().ToString());
        }

        private ApiResponse WithRequest(string body, bool moveRequired, Func<Side, string, ApiResponse> action)
        {
            if (!FlatJsonObject.TryParse(body, out FlatJsonObject request)) return Error(400, "invalid-body");
            if (!request.TryGetOptionalString("color", out string color) || !Sides.TryParse(color, out Side side))
            {
                return Error(400, "invalid-color");
            }
            if (!request.TryGetOptionalString("move", out string move)) return Error(400, "invalid-move");
            if (moveRequired && move == null) return Error(400, "invalid-move");
            return action(side, move);
        }

        private ApiResponse Changed(Refusal refusal)
        {
            if (refusal != Refusal.None) return RefusalResponse(refusal);
            Publish();
            return Ok(ChessStateJson.Write(game, seq));
        }

        private void Publish()
        {
            seq++;
            string state = ChessStateJson.Write(game, seq);
            foreach (Action<string> listener in listeners.ToArray()) listener(state);
        }

        private static ApiResponse RefusalResponse(Refusal refusal)
        {
            switch (refusal)
            {
                case Refusal.GameOver: return Error(409, "game-over");
                case Refusal.NotYourTurn: return Error(409, "not-your-turn");
                case Refusal.IllegalMove: return Error(409, "illegal-move");
                case Refusal.NoDrawToClaim: return Error(409, "no-draw-to-claim");
                case Refusal.NoDrawOffer: return Error(409, "no-draw-offer");
                case Refusal.DrawAlreadyOffered: return Error(409, "draw-already-offered");
                default: return Error(500, "internal-error");
            }
        }

        private static ApiResponse Ok(string json) => new ApiResponse(200, json);

        private static ApiResponse Error(int status, string name) =>
            new ApiResponse(status, new JsonWriter().BeginObject().Field("error", name).EndObject().ToString());
    }
}
