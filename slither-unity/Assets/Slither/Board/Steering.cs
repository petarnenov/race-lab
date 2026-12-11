using System;
using UnityEngine;

namespace RaceLab.Slither.Board
{
    // Turns the pointer into steering requests: the angle from the head to the point under the pointer,
    // sent when it changes enough, when the boost changes, or as a heartbeat, but never too often.
    public sealed class Steering
    {
        public const float MinInterval = 0.1f;
        public const float Heartbeat = 1f;
        public const float AngleStep = 0.04f;

        private float sentAt = float.NegativeInfinity;
        private float sentAngle;
        private bool sentBoost;

        [Serializable]
        private class SteerJson
        {
            public string playerId;
            public string token;
            public float angle;
            public bool boost;
        }

        // The arena angle from one arena point to another: radians from the x axis toward the y axis.
        public static float AngleTo(Vector2 from, Vector2 to) => Mathf.Atan2(to.y - from.y, to.x - from.x);

        public static string Body(PlayerSession player, float angle, bool boost) =>
            JsonUtility.ToJson(new SteerJson { playerId = player.PlayerId, token = player.Token, angle = angle, boost = boost });

        // Answers whether to send this angle and boost now, and if so counts them as sent.
        public bool ShouldSend(float angle, bool boost, float now)
        {
            if (now - sentAt < MinInterval) return false;
            var changed = boost != sentBoost || Mathf.Abs(Mathf.DeltaAngle(angle * Mathf.Rad2Deg, sentAngle * Mathf.Rad2Deg)) * Mathf.Deg2Rad >= AngleStep;
            if (!changed && now - sentAt < Heartbeat) return false;
            sentAt = now;
            sentAngle = angle;
            sentBoost = boost;
            return true;
        }
    }
}
