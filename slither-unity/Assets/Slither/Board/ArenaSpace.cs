using UnityEngine;

namespace RaceLab.Slither.Board
{
    // The arena lies on the ground plane: arena x is world x and arena y is world z.
    public static class ArenaSpace
    {
        public static Vector3 ToWorld(Vector2 point, float height) => new Vector3(point.x, height, point.y);

        public static Vector2 ToArena(Vector3 world) => new Vector2(world.x, world.z);
    }
}
