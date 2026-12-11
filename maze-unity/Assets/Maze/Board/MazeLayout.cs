using System.Collections.Generic;
using UnityEngine;

namespace RaceLab.Maze.Board
{
    // The constant maze of the maze-layout event: row 0 is the top, '#' a wall, '=' the door of the
    // chaser house, ' ' an open cell. Cells outside the grid count as open, so the outer walls get
    // a glowing rim and the tunnel row runs off both sides.
    public sealed class MazeLayout
    {
        public const char Wall = '#';
        public const char Door = '=';
        public const char Open = ' ';

        private static readonly Vector2Int[] Sides = { Vector2Int.up, Vector2Int.down, Vector2Int.left, Vector2Int.right };

        private readonly IReadOnlyList<string> rows;

        public MazeLayout(int width, int height, int tickMs, IReadOnlyList<string> rows)
        {
            Width = width;
            Height = height;
            TickMs = tickMs;
            this.rows = rows;
        }

        public int Width { get; }
        public int Height { get; }
        public int TickMs { get; }
        public float TickSeconds => TickMs / 1000f;

        public bool Contains(Vector2Int cell) => cell.x >= 0 && cell.x < Width && cell.y >= 0 && cell.y < Height;

        public bool IsWall(Vector2Int cell) => KindOf(cell) == Wall;

        public bool IsDoor(Vector2Int cell) => KindOf(cell) == Door;

        public IEnumerable<Vector2Int> CellsOf(char kind)
        {
            for (var y = 0; y < Height; y++)
            for (var x = 0; x < Width; x++)
            {
                if (rows[y][x] == kind) yield return new Vector2Int(x, y);
            }
        }

        // The grid steps (y growing downward) from a wall cell toward neighbours that are not walls:
        // the edges of the wall a player can see from a corridor.
        public IEnumerable<Vector2Int> OpenSidesOf(Vector2Int wall)
        {
            foreach (var side in Sides)
            {
                if (!IsWall(wall + side)) yield return side;
            }
        }

        private char KindOf(Vector2Int cell) => Contains(cell) ? rows[cell.y][cell.x] : Open;
    }
}
