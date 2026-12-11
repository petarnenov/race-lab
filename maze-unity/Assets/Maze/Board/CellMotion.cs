using UnityEngine;

namespace RaceLab.Maze.Board
{
    // Where a piece is drawn between two ticks, in cell coordinates. A step across the tunnel goes off
    // one side of the maze and comes back in on the other instead of sweeping across it; any other
    // jump of more than one cell (a reset after a lost life, a new level) is drawn at once.
    public static class StepMotion
    {
        public static Vector2 Between(Vector2Int from, Vector2Int to, float progress, int width)
        {
            var step = new Vector2Int(ShortestColumnStep(to.x - from.x, width), to.y - from.y);
            if (Mathf.Abs(step.x) + Mathf.Abs(step.y) > 1) return to;
            var t = Mathf.Clamp01(progress);
            var x = Mathf.Repeat(from.x + step.x * t + 0.5f, width) - 0.5f;
            return new Vector2(x, from.y + step.y * t);
        }

        private static int ShortestColumnStep(int step, int width)
        {
            if (step > width / 2) return step - width;
            if (step < -width / 2) return step + width;
            return step;
        }
    }

    // A piece that moves from its last cell to its new one over one tick.
    public sealed class CellMotion
    {
        private readonly int width;
        private Vector2Int from;
        private Vector2Int to;
        private float startedAt;
        private bool placed;

        public CellMotion(int width)
        {
            this.width = width;
        }

        public void MoveTo(Vector2Int cell, float now)
        {
            from = placed ? to : cell;
            to = cell;
            startedAt = now;
            placed = true;
        }

        public Vector2 PositionAt(float now, float tickSeconds) =>
            StepMotion.Between(from, to, (now - startedAt) / tickSeconds, width);
    }
}
