using System.Collections.Generic;
using UnityEngine;
using UnityEngine.Rendering;

namespace RaceLab.Slither.Board
{
    // Many copies of one mesh in one colour, drawn with GPU instancing: the spheres of a snake's body or the
    // food of one hue. Fill it, draw it, and clear it every frame.
    public sealed class InstancedBatch
    {
        private static readonly int BaseColor = Shader.PropertyToID("_BaseColor");
        private static readonly int EmissionColor = Shader.PropertyToID("_EmissionColor");

        private readonly List<Matrix4x4> matrices = new List<Matrix4x4>();
        private readonly MaterialPropertyBlock block = new MaterialPropertyBlock();

        public void Clear() => matrices.Clear();

        public void Add(Vector3 position, float diameter) => matrices.Add(Matrix4x4.TRS(position, Quaternion.identity, Vector3.one * diameter));

        public void Draw(Mesh mesh, Material material, Color baseColor, Color emission)
        {
            if (matrices.Count == 0) return;
            block.SetColor(BaseColor, baseColor);
            block.SetColor(EmissionColor, emission);
            var parameters = new RenderParams(material) { matProps = block, shadowCastingMode = ShadowCastingMode.On, receiveShadows = true };
            Graphics.RenderMeshInstanced(parameters, mesh, 0, matrices);
        }
    }
}
