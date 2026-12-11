using System.Collections.Generic;
using UnityEngine;

namespace RaceLab.Snake.Board
{
    // One smooth tube mesh through the centres of the body, rebuilt every frame. Its texture coordinates
    // run around the body (u, 0 on the back) and along it (v, in arena units from the head), so the skin
    // pattern rides with the snake.
    [RequireComponent(typeof(MeshFilter), typeof(MeshRenderer))]
    public sealed class SkinTube : MonoBehaviour
    {
        private const int Sides = 16;
        private const float PatternPerUnit = 0.5f;

        private readonly List<Vector3> vertices = new List<Vector3>();
        private readonly List<Vector3> normals = new List<Vector3>();
        private readonly List<Vector2> uvs = new List<Vector2>();
        private readonly List<int> triangles = new List<int>();
        private Mesh mesh;
        private int builtRings;

        public Renderer Renderer { get; private set; }

        public void Build(Material material)
        {
            mesh = new Mesh { name = "SnakeSkin" };
            mesh.MarkDynamic();
            GetComponent<MeshFilter>().sharedMesh = mesh;
            Renderer = GetComponent<MeshRenderer>();
            Renderer.sharedMaterial = material;
        }

        public void Rebuild(IReadOnlyList<Vector3> centres, IReadOnlyList<float> radii)
        {
            var rings = centres.Count;
            Renderer.enabled = rings >= 2;
            if (rings < 2) return;
            vertices.Clear();
            normals.Clear();
            uvs.Clear();
            var arc = 0f;
            var side = Vector3.right;
            for (var k = 0; k < rings; k++)
            {
                if (k > 0) arc += Vector3.Distance(centres[k - 1], centres[k]);
                var tangent = centres[Mathf.Min(k + 1, rings - 1)] - centres[Mathf.Max(k - 1, 0)];
                var across = Vector3.Cross(Vector3.up, tangent);
                if (across.sqrMagnitude > 1e-6f) side = across.normalized;
                var up = Vector3.Cross(tangent, side).normalized;
                AddRing(centres[k], radii[k], side, up, arc * PatternPerUnit);
            }
            if (rings != builtRings) WriteTriangles(rings);
            mesh.SetVertices(vertices);
            mesh.SetNormals(normals);
            mesh.SetUVs(0, uvs);
            if (rings != builtRings)
            {
                mesh.SetTriangles(triangles, 0);
                builtRings = rings;
            }
            mesh.RecalculateBounds();
        }

        private void AddRing(Vector3 centre, float radius, Vector3 side, Vector3 up, float v)
        {
            for (var j = 0; j <= Sides; j++)
            {
                var angle = (float)j / Sides * Mathf.PI * 2f;
                var direction = side * Mathf.Sin(angle) + up * Mathf.Cos(angle);
                vertices.Add(centre + direction * radius);
                normals.Add(direction);
                uvs.Add(new Vector2((float)j / Sides, v));
            }
        }

        private void WriteTriangles(int rings)
        {
            mesh.Clear();
            triangles.Clear();
            const int stride = Sides + 1;
            for (var k = 0; k < rings - 1; k++)
            for (var j = 0; j < Sides; j++)
            {
                var a = k * stride + j;
                var b = a + stride;
                triangles.Add(a);
                triangles.Add(a + 1);
                triangles.Add(b);
                triangles.Add(a + 1);
                triangles.Add(b + 1);
                triangles.Add(b);
            }
        }
    }
}
