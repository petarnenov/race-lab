using UnityEngine;

namespace RaceLab.Snake.Board
{
    // Cell (x, y) of the server grid, y growing downward on the 2D page, maps to the world with the
    // board centred on the origin and "up" on the page pointing away from the camera.
    public static class BoardGrid
    {
        public const float CellSize = 1f;
        private const float Half = (Frames.GridSize - 1) * 0.5f;

        public static Vector3 ToWorld(Vector2Int cell, float height = 0f) =>
            new Vector3((cell.x - Half) * CellSize, height, (Half - cell.y) * CellSize);

        public static float Extent => Frames.GridSize * CellSize * 0.5f;
    }
}
