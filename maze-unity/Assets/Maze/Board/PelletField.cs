using System.Collections.Generic;
using UnityEngine;

namespace RaceLab.Maze.Board
{
    // The pellets of the latest frame. Only cells whose pellet changed are touched, so eating one pellet
    // removes one object; power pellets pulse.
    public sealed class PelletField : MonoBehaviour
    {
        private const float PelletSize = 0.2f;
        private const float PowerSize = 0.46f;
        private const float Height = 0.3f;

        private readonly MaterialPropertyBlock block = new MaterialPropertyBlock();
        private readonly List<Transform> powers = new List<Transform>();
        private MazeGrid grid;
        private BoardLook look;
        private GameObject[,] pieces;
        private char[,] kinds;

        public void Build(MazeLayout layout, MazeGrid mazeGrid, BoardLook boardLook)
        {
            grid = mazeGrid;
            look = boardLook;
            pieces = new GameObject[layout.Height, layout.Width];
            kinds = new char[layout.Height, layout.Width];
            for (var y = 0; y < layout.Height; y++)
            for (var x = 0; x < layout.Width; x++)
            {
                kinds[y, x] = MazeLayout.Open;
            }
        }

        public void Show(IReadOnlyList<string> rows)
        {
            for (var y = 0; y < rows.Count; y++)
            for (var x = 0; x < rows[y].Length; x++)
            {
                if (kinds[y, x] != rows[y][x]) Replace(new Vector2Int(x, y), rows[y][x]);
            }
        }

        private void Update()
        {
            var size = PowerSize * (1f + 0.22f * Mathf.Sin(Time.time * 6f));
            foreach (var power in powers) power.localScale = Vector3.one * size;
        }

        private void Replace(Vector2Int cell, char kind)
        {
            var old = pieces[cell.y, cell.x];
            if (old != null)
            {
                powers.Remove(old.transform);
                Destroy(old);
            }
            kinds[cell.y, cell.x] = kind;
            pieces[cell.y, cell.x] = kind == MazeLayout.Open ? null : Make(cell, kind == Frames.PowerPellet);
        }

        private GameObject Make(Vector2Int cell, bool isPower)
        {
            var color = isPower ? BoardLook.PowerColor : BoardLook.PelletColor;
            var piece = Shapes.Place(Shapes.Make(PrimitiveType.Sphere, isPower ? "Power" : "Pellet", transform, look.Glow),
                grid.ToWorld(cell, Height), Vector3.one * (isPower ? PowerSize : PelletSize));
            Shapes.Tint(piece.GetComponent<Renderer>(), block, color, BoardLook.Hdr(color, isPower ? 1.6f : 0.9f));
            if (isPower) powers.Add(piece.transform);
            return piece;
        }
    }
}
