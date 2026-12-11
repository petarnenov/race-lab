using UnityEngine;

namespace RaceLab.Maze.Board
{
    // The maze itself: a dark floor, every wall cell as a dark block with neon strips along the edges that
    // face a corridor, and the door of the chaser house as a thin glowing bar. The strips share one
    // material copy so a single colour change makes them all breathe.
    public sealed class MazeView : MonoBehaviour
    {
        private const float WallHeight = 0.6f;
        private const float EdgeThickness = 0.07f;

        private readonly MaterialPropertyBlock block = new MaterialPropertyBlock();
        private Material edges;

        public void Build(MazeLayout layout, MazeGrid grid, BoardLook look)
        {
            edges = new Material(look.Glow);
            BuildFloor(grid, look);
            foreach (var wall in layout.CellsOf(MazeLayout.Wall)) BuildWall(layout, grid, look, wall);
            foreach (var door in layout.CellsOf(MazeLayout.Door)) BuildDoor(grid, look, door);
        }

        private void Update()
        {
            if (edges == null) return;
            var breath = 0.9f + 0.35f * Mathf.Sin(Time.time * 1.3f);
            edges.SetColor(Shapes.BaseColor, BoardLook.EdgeColor);
            edges.SetColor(Shapes.EmissionColor, BoardLook.Hdr(BoardLook.EdgeColor, breath));
        }

        private void OnDestroy()
        {
            if (edges != null) Destroy(edges);
        }

        private void BuildFloor(MazeGrid grid, BoardLook look)
        {
            Shapes.Place(Shapes.Make(PrimitiveType.Cube, "Floor", transform, look.Floor),
                new Vector3(0f, -0.25f, 0f), new Vector3(grid.Size.x + 1.5f, 0.5f, grid.Size.y + 1.5f));
        }

        private void BuildWall(MazeLayout layout, MazeGrid grid, BoardLook look, Vector2Int cell)
        {
            var centre = grid.ToWorld(cell);
            Shapes.Place(Shapes.Make(PrimitiveType.Cube, "Wall", transform, look.Wall),
                centre + Vector3.up * (WallHeight * 0.5f), new Vector3(1f, WallHeight, 1f));
            foreach (var side in layout.OpenSidesOf(cell))
            {
                var facing = MazeGrid.Facing(side);
                var along = new Vector3(Mathf.Abs(facing.z), 0f, Mathf.Abs(facing.x));
                var across = new Vector3(Mathf.Abs(facing.x), 0f, Mathf.Abs(facing.z));
                var scale = along * 1.04f + (Vector3.up + across) * EdgeThickness;
                var edge = Shapes.Make(PrimitiveType.Cube, "Edge", transform, edges);
                Shapes.Place(edge, centre + facing * 0.49f + Vector3.up * WallHeight, scale);
            }
        }

        private void BuildDoor(MazeGrid grid, BoardLook look, Vector2Int cell)
        {
            var door = Shapes.Place(Shapes.Make(PrimitiveType.Cube, "Door", transform, look.Glow),
                grid.ToWorld(cell, 0.3f), new Vector3(1f, 0.08f, 0.14f));
            Shapes.Tint(door.GetComponent<Renderer>(), block, BoardLook.DoorColor, BoardLook.Hdr(BoardLook.DoorColor, 1.2f));
        }
    }
}
