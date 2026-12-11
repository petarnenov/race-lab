using System;
using UnityEngine;

namespace RaceLab.Slither.Board
{
    // The player the page around the board plays as. An empty id means the page has no player: the board
    // only watches the arena.
    public sealed class PlayerSession
    {
        public string PlayerId { get; private set; } = "";
        public string Token { get; private set; } = "";

        public bool HasPlayer => PlayerId != "";

        [Serializable]
        private class PlayerJson
        {
            public string type;
            public string playerId;
            public string token;
        }

        // Takes the player of a "slither-player" message; answers false and keeps the player for anything else.
        public bool TryApply(string json)
        {
            PlayerJson parsed;
            try
            {
                parsed = JsonUtility.FromJson<PlayerJson>(json);
            }
            catch (ArgumentException)
            {
                return false;
            }
            if (parsed == null || parsed.type != "slither-player" || parsed.playerId == null || parsed.token == null) return false;
            PlayerId = parsed.playerId;
            Token = parsed.token;
            return true;
        }
    }
}
