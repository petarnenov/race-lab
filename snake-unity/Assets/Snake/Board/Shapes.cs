using UnityEngine;

namespace RaceLab.Snake.Board
{
    // Small helpers that make primitive parts without colliders, since the board needs no physics.
    public static class Shapes
    {
        private static BoardMeshes meshes;
        public static readonly int BaseColor = Shader.PropertyToID("_BaseColor");
        public static readonly int EmissionColor = Shader.PropertyToID("_EmissionColor");

        public static GameObject Make(PrimitiveType type, string name, Transform parent, Material material)
        {
            var part = new GameObject(name);
            part.transform.SetParent(parent, false);
            part.AddComponent<MeshFilter>().sharedMesh = Meshes().For(type);
            part.AddComponent<MeshRenderer>().sharedMaterial = material;
            return part;
        }

        private static BoardMeshes Meshes()
        {
            if (meshes != null) return meshes;
            meshes = Resources.Load<BoardMeshes>(BoardMeshes.ResourceName);
            if (meshes == null) throw new MissingReferenceException($"Missing Resources/{BoardMeshes.ResourceName}; run the board setup");
            return meshes;
        }

        public static GameObject Place(GameObject part, Vector3 position, Vector3 scale)
        {
            part.transform.localPosition = position;
            part.transform.localScale = scale;
            return part;
        }

        public static void Tint(Renderer renderer, MaterialPropertyBlock block, Color baseColor, Color emission)
        {
            renderer.GetPropertyBlock(block);
            block.SetColor(BaseColor, baseColor);
            block.SetColor(EmissionColor, emission);
            renderer.SetPropertyBlock(block);
        }

        public static Light AddPointLight(Transform parent, Color color, float range, float intensity)
        {
            var light = new GameObject("Light").AddComponent<Light>();
            light.transform.SetParent(parent, false);
            light.type = LightType.Point;
            light.color = color;
            light.range = range;
            light.intensity = intensity;
            light.shadows = LightShadows.None;
            return light;
        }
    }
}
