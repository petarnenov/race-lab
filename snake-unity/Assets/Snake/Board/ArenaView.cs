using UnityEngine;

namespace RaceLab.Snake.Board
{
    // The stage: a glossy floor of tiles, a glowing grid, neon rails and corner pylons, drifting motes and
    // a starfield far below.
    public sealed class ArenaView : MonoBehaviour
    {
        private const float RailHeight = 0.35f;
        private readonly MaterialPropertyBlock block = new MaterialPropertyBlock();
        private Renderer[] rails;

        public void Build(BoardLook look)
        {
            BuildFloor(look);
            BuildGridLines(look);
            BuildRails(look);
            BuildPylons(look);
            Effects.AddMotes(transform, look.Particle, BoardGrid.Extent);
            Effects.AddStarfield(transform, look.Particle);
            Effects.AddNebula(transform, look.Particle);
        }

        private void Update()
        {
            var pulse = 0.6f + 0.3f * Mathf.Sin(Time.time * 1.7f);
            for (var i = 0; i < rails.Length; i++)
            {
                var hue = Mathf.Repeat(0.75f + 0.08f * Mathf.Sin(Time.time * 0.4f + i), 1f);
                var color = Color.HSVToRGB(hue, 0.75f, 1f);
                Shapes.Tint(rails[i], block, color, BoardLook.Hdr(color, pulse));
            }
        }

        private void BuildFloor(BoardLook look)
        {
            var extent = BoardGrid.Extent;
            Shapes.Place(Shapes.Make(PrimitiveType.Cube, "Base", transform, look.Floor),
                new Vector3(0, -0.45f, 0), new Vector3(extent * 2 + 2.2f, 0.8f, extent * 2 + 2.2f));
            for (var y = 0; y < Frames.GridSize; y++)
            for (var x = 0; x < Frames.GridSize; x++)
            {
                var tile = Shapes.Place(Shapes.Make(PrimitiveType.Cube, "Tile", transform, look.Tile),
                    BoardGrid.ToWorld(new Vector2Int(x, y), -0.06f), new Vector3(0.94f, 0.1f, 0.94f));
                var shade = (x + y) % 2 == 0 ? 0.055f : 0.075f;
                Shapes.Tint(tile.GetComponent<Renderer>(), block, new Color(shade, shade * 1.15f, shade * 1.6f), Color.black);
            }
        }

        private void BuildGridLines(BoardLook look)
        {
            var extent = BoardGrid.Extent;
            var emission = BoardLook.Hdr(BoardLook.GridColor, 0.2f);
            for (var i = 0; i <= Frames.GridSize; i++)
            {
                var offset = -extent + i * BoardGrid.CellSize;
                Line(look, new Vector3(offset, 0, 0), new Vector3(0.03f, 0.02f, extent * 2), emission);
                Line(look, new Vector3(0, 0, offset), new Vector3(extent * 2, 0.02f, 0.03f), emission);
            }
        }

        private void Line(BoardLook look, Vector3 position, Vector3 scale, Color emission)
        {
            var line = Shapes.Place(Shapes.Make(PrimitiveType.Cube, "GridLine", transform, look.Glow), position, scale);
            Shapes.Tint(line.GetComponent<Renderer>(), block, BoardLook.GridColor, emission);
        }

        private void BuildRails(BoardLook look)
        {
            var e = BoardGrid.Extent + 0.25f;
            var length = e * 2 + 0.5f;
            rails = new[]
            {
                Rail(look, new Vector3(0, RailHeight, e), new Vector3(length, 0.12f, 0.12f)),
                Rail(look, new Vector3(0, RailHeight, -e), new Vector3(length, 0.12f, 0.12f)),
                Rail(look, new Vector3(e, RailHeight, 0), new Vector3(0.12f, 0.12f, length)),
                Rail(look, new Vector3(-e, RailHeight, 0), new Vector3(0.12f, 0.12f, length)),
            };
        }

        private Renderer Rail(BoardLook look, Vector3 position, Vector3 scale) =>
            Shapes.Place(Shapes.Make(PrimitiveType.Cube, "Rail", transform, look.Glow), position, scale).GetComponent<Renderer>();

        private void BuildPylons(BoardLook look)
        {
            var e = BoardGrid.Extent + 0.25f;
            foreach (var corner in new[] { new Vector3(e, 0, e), new Vector3(-e, 0, e), new Vector3(e, 0, -e), new Vector3(-e, 0, -e) })
            {
                Shapes.Place(Shapes.Make(PrimitiveType.Cube, "Pylon", transform, look.Floor), corner + Vector3.up * 0.4f, new Vector3(0.5f, 1.2f, 0.5f));
                var cap = Shapes.Place(Shapes.Make(PrimitiveType.Sphere, "PylonCap", transform, look.Glow), corner + Vector3.up * 1.15f, Vector3.one * 0.32f);
                Shapes.Tint(cap.GetComponent<Renderer>(), block, Color.cyan, BoardLook.Hdr(new Color(0.3f, 0.9f, 1f), 1f));
            }
        }
    }
}
