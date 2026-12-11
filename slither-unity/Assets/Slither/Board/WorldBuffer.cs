using System.Collections.Generic;
using UnityEngine;

namespace RaceLab.Slither.Board
{
    // The last two frames of the arena. The arena steps only a few times a second, so the board draws each
    // snake on its way from the previous frame to the latest one, a tick behind the server but smooth.
    public sealed class WorldBuffer
    {
        private float latestAt;

        public WorldFrame Previous { get; private set; }
        public WorldFrame Latest { get; private set; }

        public void Push(WorldFrame frame, float now)
        {
            Previous = Latest;
            Latest = frame;
            latestAt = now;
        }

        // How far the drawing is from the previous frame (0) to the latest (1).
        public float Progress(float now)
        {
            if (Latest == null) return 1f;
            return Mathf.Clamp01((now - latestAt) / Latest.TickSeconds);
        }

        // The points of the latest snake as drawn at progress, head first.
        public void Blend(SnakeState latest, float progress, List<Vector2> into)
        {
            into.Clear();
            var previous = Previous?.Find(latest.Id);
            for (var index = 0; index < latest.Points.Length; index++)
            {
                var to = latest.Points[index];
                var from = previous != null && index < previous.Points.Length ? previous.Points[index] : to;
                into.Add(Vector2.Lerp(from, to, progress));
            }
        }
    }
}
