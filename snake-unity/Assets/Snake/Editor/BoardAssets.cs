using System.IO;
using RaceLab.Snake.Board;
using UnityEditor;
using UnityEngine;
using UnityEngine.Rendering;
using UnityEngine.Rendering.Universal;

namespace RaceLab.Snake.Editor
{
    // Writes the assets of the 3D board: the URP pipeline with HDR and MSAA, the post-processing profile
    // that gives the neon look, and the materials the player loads from Resources.
    public static class BoardAssets
    {
        private const string RenderingFolder = "Assets/Snake/Rendering";
        private const string MaterialFolder = "Assets/Snake/Board/Resources/SnakeMaterials";
        private const string PostProcessDataPath = "Packages/com.unity.render-pipelines.universal/Runtime/Data/PostProcessData.asset";
        private const string LitShader = "Universal Render Pipeline/Lit";
        private const string ParticleShader = "Universal Render Pipeline/Particles/Unlit";

        public static VolumeProfile WriteAll()
        {
            Directory.CreateDirectory(RenderingFolder);
            Directory.CreateDirectory(MaterialFolder);
            UsePipeline(WritePipeline());
            WriteMaterials();
            WriteMeshes();
            var profile = WriteVolumeProfile();
            AssetDatabase.SaveAssets();
            return profile;
        }

        private static UniversalRenderPipelineAsset WritePipeline()
        {
            var renderer = ScriptableObject.CreateInstance<UniversalRendererData>();
            renderer.postProcessData = AssetDatabase.LoadAssetAtPath<PostProcessData>(PostProcessDataPath);
            renderer.renderingMode = RenderingMode.Forward;
            Replace(renderer, $"{RenderingFolder}/SnakeRenderer.asset");

            var pipeline = UniversalRenderPipelineAsset.Create(renderer);
            pipeline.supportsHDR = true;
            pipeline.msaaSampleCount = 4;
            pipeline.shadowDistance = 45f;
            pipeline.mainLightShadowmapResolution = 2048;
            pipeline.maxAdditionalLightsCount = 8;
            Replace(pipeline, $"{RenderingFolder}/SnakePipeline.asset");
            return pipeline;
        }

        private static void UsePipeline(UniversalRenderPipelineAsset pipeline)
        {
            GraphicsSettings.defaultRenderPipeline = pipeline;
            var current = QualitySettings.GetQualityLevel();
            for (var level = 0; level < QualitySettings.names.Length; level++)
            {
                QualitySettings.SetQualityLevel(level, false);
                QualitySettings.renderPipeline = pipeline;
            }
            QualitySettings.SetQualityLevel(current, false);
        }

        private static void WriteMaterials()
        {
            Lit("Floor", new Color(0.04f, 0.055f, 0.09f), metallic: 0.6f, smoothness: 0.85f, Color.black);
            Lit("Tile", new Color(0.06f, 0.07f, 0.1f), metallic: 0.4f, smoothness: 0.93f, Color.black);
            Lit("Glow", Color.white, metallic: 0f, smoothness: 0.5f, Color.white);
            Lit("Snake", BoardLook.HeadColor, metallic: 0.25f, smoothness: 0.9f, BoardLook.HeadColor);
            Lit("Eye", Color.white, metallic: 0f, smoothness: 0.95f, Color.white * 0.6f);
            Lit("Pupil", new Color(0.02f, 0.02f, 0.03f), metallic: 0f, smoothness: 1f, Color.black);
            Lit("Mouse", BoardLook.MouseColor, metallic: 0.1f, smoothness: 0.75f, BoardLook.MouseColor);
            Lit("Poison", BoardLook.PoisonColor, metallic: 0.1f, smoothness: 0.75f, BoardLook.PoisonColor);
            AdditiveParticle("Particle", WriteSoftDot());
            Skin(WriteSkinPattern());
        }

        private static void WriteMeshes()
        {
            var meshes = ScriptableObject.CreateInstance<BoardMeshes>();
            meshes.sphere = PrimitiveMesh(PrimitiveType.Sphere);
            meshes.cube = PrimitiveMesh(PrimitiveType.Cube);
            meshes.cylinder = PrimitiveMesh(PrimitiveType.Cylinder);
            Replace(meshes, $"Assets/Snake/Board/Resources/{BoardMeshes.ResourceName}.asset");
        }

        private static Mesh PrimitiveMesh(PrimitiveType type)
        {
            var primitive = GameObject.CreatePrimitive(type);
            var mesh = primitive.GetComponent<MeshFilter>().sharedMesh;
            Object.DestroyImmediate(primitive);
            return mesh;
        }

        private static void Lit(string name, Color baseColor, float metallic, float smoothness, Color emission)
        {
            var material = new Material(Shader.Find(LitShader)) { name = name };
            material.SetColor("_BaseColor", baseColor);
            material.SetFloat("_Metallic", metallic);
            material.SetFloat("_Smoothness", smoothness);
            material.SetColor("_EmissionColor", emission);
            material.EnableKeyword("_EMISSION");
            material.globalIlluminationFlags = MaterialGlobalIlluminationFlags.RealtimeEmissive;
            material.enableInstancing = true;
            Replace(material, $"{MaterialFolder}/{name}.mat");
        }

        private static void Skin(Texture2D pattern)
        {
            var material = new Material(Shader.Find(LitShader)) { name = "Skin" };
            material.SetTexture("_BaseMap", pattern);
            material.SetColor("_BaseColor", Color.white);
            material.SetFloat("_Metallic", 0.1f);
            material.SetFloat("_Smoothness", 0.5f);
            material.SetTexture("_EmissionMap", pattern);
            material.SetColor("_EmissionColor", Color.white);
            material.EnableKeyword("_EMISSION");
            material.globalIlluminationFlags = MaterialGlobalIlluminationFlags.RealtimeEmissive;
            Replace(material, $"{MaterialFolder}/Skin.mat");
        }

        // A viper's skin, one repeat for two cells of length: u runs around the body with the back at 0,
        // v along it. A dark zigzag runs down the back between bright edges, dark blotches mark the flanks,
        // the belly is pale and every scale is outlined.
        private static Texture2D WriteSkinPattern()
        {
            const int width = 256;
            const int height = 512;
            var path = $"{RenderingFolder}/SkinPattern.png";
            var texture = new Texture2D(width, height, TextureFormat.RGBA32, false);
            for (var y = 0; y < height; y++)
            for (var x = 0; x < width; x++)
            {
                texture.SetPixel(x, y, SkinColor((x + 0.5f) / width, (y + 0.5f) / height));
            }
            File.WriteAllBytes(path, texture.EncodeToPNG());
            Object.DestroyImmediate(texture);
            AssetDatabase.ImportAsset(path);
            var importer = (TextureImporter)AssetImporter.GetAtPath(path);
            importer.wrapMode = TextureWrapMode.Repeat;
            importer.mipmapEnabled = true;
            importer.anisoLevel = 8;
            importer.SaveAndReimport();
            return AssetDatabase.LoadAssetAtPath<Texture2D>(path);
        }

        private static Color SkinColor(float u, float v)
        {
            var aroundFromBack = u < 0.5f ? u : u - 1f;
            var towardBelly = Mathf.Abs(aroundFromBack) * 2f;
            var zigzag = 0.14f * Triangle(v * 4f);
            var fromStripe = Mathf.Abs(aroundFromBack * 2f - zigzag);

            Color color;
            if (towardBelly > 0.72f) color = new Color(0.78f, 0.82f, 0.48f);
            else if (fromStripe < 0.13f) color = new Color(0.03f, 0.1f, 0.05f);
            else if (fromStripe < 0.19f) color = new Color(0.7f, 1f, 0.35f);
            else color = new Color(0.16f, 0.62f, 0.24f);

            var blotchV = Mathf.Repeat(v * 4f + 0.5f, 1f) - 0.5f;
            var blotchU = towardBelly - 0.5f;
            if (blotchV * blotchV / 0.03f + blotchU * blotchU / 0.012f < 1f) color = new Color(0.04f, 0.16f, 0.07f);

            var row = Mathf.Floor(v * 48f);
            var scaleU = Mathf.Repeat(u * 24f + (row % 2f) * 0.5f, 1f) - 0.5f;
            var scaleV = Mathf.Repeat(v * 48f, 1f) - 0.5f;
            var rim = Mathf.Clamp01((Mathf.Max(Mathf.Abs(scaleU), Mathf.Abs(scaleV)) - 0.36f) * 7f);
            return Color.Lerp(color, color * 0.55f, rim);
        }

        // -1 to 1 and back once per unit.
        private static float Triangle(float x) => 1f - 4f * Mathf.Abs(Mathf.Repeat(x, 1f) - 0.5f);

        private static void AdditiveParticle(string name, Texture2D texture)
        {
            var material = new Material(Shader.Find(ParticleShader)) { name = name };
            material.SetTexture("_BaseMap", texture);
            material.SetColor("_BaseColor", Color.white);
            material.SetFloat("_Surface", 1f);
            material.SetFloat("_Blend", 2f);
            material.SetFloat("_SrcBlend", (float)BlendMode.SrcAlpha);
            material.SetFloat("_DstBlend", (float)BlendMode.One);
            material.SetFloat("_SrcBlendAlpha", (float)BlendMode.One);
            material.SetFloat("_DstBlendAlpha", (float)BlendMode.One);
            material.SetFloat("_ZWrite", 0f);
            material.SetOverrideTag("RenderType", "Transparent");
            material.EnableKeyword("_SURFACE_TYPE_TRANSPARENT");
            material.renderQueue = (int)RenderQueue.Transparent;
            Replace(material, $"{MaterialFolder}/{name}.mat");
        }

        // A white dot with a soft edge, the sprite of every particle.
        private static Texture2D WriteSoftDot()
        {
            const int size = 64;
            var path = $"{RenderingFolder}/SoftDot.png";
            var texture = new Texture2D(size, size, TextureFormat.RGBA32, false);
            for (var y = 0; y < size; y++)
            for (var x = 0; x < size; x++)
            {
                var distance = Vector2.Distance(new Vector2(x + 0.5f, y + 0.5f), Vector2.one * size * 0.5f) / (size * 0.5f);
                var alpha = Mathf.Pow(Mathf.Clamp01(1f - distance), 2.2f);
                texture.SetPixel(x, y, new Color(1f, 1f, 1f, alpha));
            }
            File.WriteAllBytes(path, texture.EncodeToPNG());
            Object.DestroyImmediate(texture);
            AssetDatabase.ImportAsset(path);
            var importer = (TextureImporter)AssetImporter.GetAtPath(path);
            importer.alphaIsTransparency = true;
            importer.mipmapEnabled = true;
            importer.SaveAndReimport();
            return AssetDatabase.LoadAssetAtPath<Texture2D>(path);
        }

        private static VolumeProfile WriteVolumeProfile()
        {
            var profile = ScriptableObject.CreateInstance<VolumeProfile>();
            Replace(profile, $"{RenderingFolder}/SnakeLook.asset");

            var bloom = profile.Add<Bloom>(true);
            bloom.threshold.Override(1.1f);
            bloom.intensity.Override(0.6f);
            bloom.scatter.Override(0.6f);
            bloom.highQualityFiltering.Override(true);

            profile.Add<Tonemapping>(true).mode.Override(TonemappingMode.ACES);

            var vignette = profile.Add<Vignette>(true);
            vignette.intensity.Override(0.4f);
            vignette.smoothness.Override(0.45f);
            vignette.color.Override(new Color(0.02f, 0f, 0.06f));

            profile.Add<ChromaticAberration>(true).intensity.Override(0.18f);

            var colors = profile.Add<ColorAdjustments>(true);
            colors.postExposure.Override(0f);
            colors.contrast.Override(18f);
            colors.saturation.Override(14f);

            foreach (var component in profile.components) AssetDatabase.AddObjectToAsset(component, profile);
            EditorUtility.SetDirty(profile);
            return profile;
        }

        private static void Replace(Object asset, string path)
        {
            AssetDatabase.DeleteAsset(path);
            AssetDatabase.CreateAsset(asset, path);
        }
    }
}
