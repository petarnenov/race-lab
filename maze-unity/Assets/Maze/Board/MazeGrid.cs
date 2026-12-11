using UnityEngine;

namespace RaceLab.Maze.Board
{
    // Cell (x, y) of the server maze, y growing downward on the page, maps to the world with the maze
    // centred on the origin and the top row away from the camera.
    public sealed class MazeGrid
    {
        private readonly float halfWidth;
        private readonly float halfHeight;

        public MazeGrid(int width, int height)
        {
            Size = new Vector2(width, height);
            halfWidth = (width - 1) * 0.5f;
            halfHeight = (height - 1) * 0.5f;
        }

        public Vector2 Size { get; }

        public Vector3 ToWorld(Vector2 cell, float height = 0f) => new Vector3(cell.x - halfWidth, height, halfHeight - cell.y);

        public static Vector3 Facing(Vector2Int heading) => new Vector3(heading.x, 0f, -heading.y);
    }
}
