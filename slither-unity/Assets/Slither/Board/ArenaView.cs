using UnityEngine;

namespace RaceLab.Slither.Board
{
    // The round floor of the arena with its hexagon pattern and the glowing wall around it.
    public sealed class ArenaView : MonoBehaviour
    {
        private const int Sides = 160;
        private const float WallHeight = 1.4f;
        private const float PatternSize = 6f;

        private float radius;

        public void Build(BoardLook look, float arenaRadius)
        {
            radius = arenaRadius;
            Part("Floor", FloorMesh(), look.Floor);
            Part("Wall", WallMesh(), look.Wall);
        }

        public bool Matches(float arenaRadius) => Mathf.Approximately(radius, arenaRadius);

        private void Part(string partName, Mesh mesh, Material material)
        {
            var part = new GameObject(partName);
            part.transform.SetParent(transform, false);
            part.AddComponent<MeshFilter>().sharedMesh = mesh;
            part.AddComponent<MeshRenderer>().sharedMaterial = material;
        }

        private Mesh FloorMesh()
        {
            var vertices = new Vector3[Sides + 1];
            var uvs = new Vector2[Sides + 1];
            var triangles = new int[Sides * 3];
            for (var side = 0; side < Sides; side++)
            {
                var angle = side * Mathf.PI * 2f / Sides;
                var point = new Vector2(Mathf.Cos(angle), Mathf.Sin(angle)) * radius;
                vertices[side + 1] = ArenaSpace.ToWorld(point, 0f);
                uvs[side + 1] = point / PatternSize;
                triangles[side * 3] = 0;
                triangles[side * 3 + 1] = (side + 1) % Sides + 1;
                triangles[side * 3 + 2] = side + 1;
            }
            return Finish(new Mesh { name = "Floor", vertices = vertices, uv = uvs, triangles = triangles });
        }

        // A band facing the centre, open at the top.
        private Mesh WallMesh()
        {
            var vertices = new Vector3[(Sides + 1) * 2];
            var uvs = new Vector2[vertices.Length];
            var triangles = new int[Sides * 6];
            for (var side = 0; side <= Sides; side++)
            {
                var angle = side * Mathf.PI * 2f / Sides;
                var point = new Vector2(Mathf.Cos(angle), Mathf.Sin(angle)) * radius;
                vertices[side * 2] = ArenaSpace.ToWorld(point, 0f);
                vertices[side * 2 + 1] = ArenaSpace.ToWorld(point, WallHeight);
                uvs[side * 2] = new Vector2(side, 0f);
                uvs[side * 2 + 1] = new Vector2(side, 1f);
                if (side == Sides) break;
                var at = side * 6;
                var bottom = side * 2;
                triangles[at] = bottom;
                triangles[at + 1] = bottom + 1;
                triangles[at + 2] = bottom + 2;
                triangles[at + 3] = bottom + 1;
                triangles[at + 4] = bottom + 3;
                triangles[at + 5] = bottom + 2;
            }
            return Finish(new Mesh { name = "Wall", vertices = vertices, uv = uvs, triangles = triangles });
        }

        private static Mesh Finish(Mesh mesh)
        {
            mesh.RecalculateNormals();
            mesh.RecalculateBounds();
            return mesh;
        }
    }
}
