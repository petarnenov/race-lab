using System.Collections.Generic;
using UnityEngine;

namespace RaceLab.Snake.Board
{
    // Glides each segment from where it was drawn to its new cell over one server tick, so the snake moves
    // smoothly although the server sends whole cells. The tick length is measured from the frames.
    public sealed class Slither
    {
        private const float MinTick = 0.05f;
        private const float MaxTick = 1.2f;
        private const float JumpDistance = 1.6f;

        private readonly List<Vector3> from = new List<Vector3>();
        private readonly List<Vector3> to = new List<Vector3>();
        private float startedAt;
        private float lastFrameAt = -1f;

        public float TickSeconds { get; private set; } = 0.5f;
        public int Count => to.Count;

        public void Follow(IReadOnlyList<Vector2Int> cells, float now)
        {
            var drawn = Snapshot(now);
            to.Clear();
            foreach (var cell in cells) to.Add(BoardGrid.ToWorld(cell));
            from.Clear();
            from.AddRange(IsJump(drawn) ? to : drawn);
            MeasureTick(now);
            startedAt = now;
        }

        public float Progress(float now) => Mathf.Clamp01((now - startedAt) / TickSeconds);

        public Vector3 PositionOf(int index, float now)
        {
            var start = from.Count == 0 ? to[index] : from[Mathf.Min(index, from.Count - 1)];
            return Vector3.Lerp(start, to[index], Smooth(Progress(now)));
        }

        private List<Vector3> Snapshot(float now)
        {
            var drawn = new List<Vector3>(to.Count);
            for (var i = 0; i < to.Count; i++) drawn.Add(PositionOf(i, now));
            return drawn;
        }

        // A restart or a first frame puts the snake far from where it was drawn: it appears there at once.
        private bool IsJump(List<Vector3> drawn) => drawn.Count == 0 || Vector3.Distance(drawn[0], to[0]) > JumpDistance;

        private void MeasureTick(float now)
        {
            if (lastFrameAt >= 0f) TickSeconds = Mathf.Lerp(TickSeconds, Mathf.Clamp(now - lastFrameAt, MinTick, MaxTick), 0.5f);
            lastFrameAt = now;
        }

        private static float Smooth(float t) => t * t * (3f - 2f * t);
    }
}
