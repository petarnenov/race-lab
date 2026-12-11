using System.IO;
using RaceLab.Slither.Board;
using UnityEditor;
using UnityEngine;
using UnityEngine.Rendering;
using UnityEngine.Rendering.Universal;

namespace RaceLab.Slither.Editor
{
    // Writes the assets of the slither board: the URP pipeline with HDR and MSAA, the post-processing
    // profile, the hexagon floor pattern, and the materials and meshes the player loads from Resources.
    public static class BoardAssets
    {
        private const string RenderingFolder = "Assets/Slither/Rendering";
        private const string ResourcesFolder = "Assets/Slither/Board/Resources";
        private const string MaterialFolder = ResourcesFolder + "/SlitherMaterials";
        private const string PostProcessDataPath = "Packages/com.unity.render-pipelines.universal/Runtime/Data/PostProcessData.asset";
        private const string LitShader = "Universal Render Pipeline/Lit";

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
            Replace(renderer, $"{RenderingFolder}/SlitherRenderer.asset");

            var pipeline = UniversalRenderPipelineAsset.Create(renderer);
            pipeline.supportsHDR = true;
            pipeline.msaaSampleCount = 4;
            pipeline.shadowDistance = 80f;
            pipeline.mainLightShadowmapResolution = 2048;
            Replace(pipeline, $"{RenderingFolder}/SlitherPipeline.asset");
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
            var floor = Lit("Floor", Color.white, metallic: 0.3f, smoothness: 0.75f, Color.white, twoSided: true);
            var pattern = WriteHexPattern();
            floor.SetTexture("_BaseMap", pattern);
            floor.SetTexture("_EmissionMap", pattern);
            floor.SetColor("_EmissionColor", Palette.Glow(new Color(0.25f, 0.5f, 1f), -2.5f));
            Lit("Wall", Palette.Wall, metallic: 0f, smoothness: 0.4f, Palette.Glow(Palette.Wall, 0.8f), twoSided: true);
            Lit("Body", Color.white, metallic: 0.15f, smoothness: 0.88f, Color.black, twoSided: false);
            Lit("Food", Color.white, metallic: 0f, smoothness: 0.9f, Color.white, twoSided: false);
            Lit("Eye", Color.white, metallic: 0f, smoothness: 0.95f, Color.white * 0.3f, twoSided: false);
            Lit("Pupil", new Color(0.02f, 0.02f, 0.03f), metallic: 0f, smoothness: 1f, Color.black, twoSided: false);
            AssetDatabase.SaveAssets();
        }

        private static Material Lit(string name, Color baseColor, float metallic, float smoothness, Color emission, bool twoSided)
        {
            var material = new Material(Shader.Find(LitShader)) { name = name };
            material.SetColor("_BaseColor", baseColor);
            material.SetFloat("_Metallic", metallic);
            material.SetFloat("_Smoothness", smoothness);
            material.SetColor("_EmissionColor", emission);
            material.EnableKeyword("_EMISSION");
            material.globalIlluminationFlags = MaterialGlobalIlluminationFlags.RealtimeEmissive;
            material.enableInstancing = true;
            if (twoSided) material.SetFloat("_Cull", (float)CullMode.Off);
            Replace(material, $"{MaterialFolder}/{name}.mat");
            return material;
        }

        // Dark hexagon cells with bright thin rims; one texture repeat holds one cell width and two rows.
        private static Texture2D WriteHexPattern()
        {
            const int size = 256;
            var path = $"{RenderingFolder}/HexPattern.png";
            var texture = new Texture2D(size, size, TextureFormat.RGBA32, false);
            for (var y = 0; y < size; y++)
            for (var x = 0; x < size; x++)
            {
                texture.SetPixel(x, y, HexColor((x + 0.5f) / size, (y + 0.5f) / size));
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

        private static Color HexColor(float u, float v)
        {
            var edge = HexEdgeDistance(new Vector2(u * 2f, v * 2f * 0.8660254f * 2f));
            var rim = Mathf.Clamp01(1f - edge / 0.06f);
            var cell = new Color(0.07f, 0.09f, 0.14f);
            var line = new Color(0.22f, 0.35f, 0.6f);
            return Color.Lerp(cell, line, rim);
        }

        // Distance to the nearest hexagon edge for a pointy-top hex grid with unit cell width.
        private static float HexEdgeDistance(Vector2 point)
        {
            var size = new Vector2(1f, 1.7320508f);
            var half = size * 0.5f;
            var a = Mod(point, size) - half;
            var b = Mod(point - half, size) - half;
            var local = a.sqrMagnitude < b.sqrMagnitude ? a : b;
            local = new Vector2(Mathf.Abs(local.x), Mathf.Abs(local.y));
            var toEdge = Mathf.Max(local.x, Vector2.Dot(local, new Vector2(0.5f, 0.8660254f)));
            return 0.5f - toEdge;
        }

        private static Vector2 Mod(Vector2 value, Vector2 size) => new Vector2(Mathf.Repeat(value.x, size.x), Mathf.Repeat(value.y, size.y));

        private static void WriteMeshes()
        {
            var meshes = ScriptableObject.CreateInstance<BoardMeshes>();
            var primitive = GameObject.CreatePrimitive(PrimitiveType.Sphere);
            meshes.sphere = primitive.GetComponent<MeshFilter>().sharedMesh;
            Object.DestroyImmediate(primitive);
            Replace(meshes, $"{ResourcesFolder}/{BoardMeshes.ResourceName}.asset");
        }

        private static VolumeProfile WriteVolumeProfile()
        {
            var profile = ScriptableObject.CreateInstance<VolumeProfile>();
            Replace(profile, $"{RenderingFolder}/SlitherLook.asset");

            var bloom = profile.Add<Bloom>(true);
            bloom.threshold.Override(1.05f);
            bloom.intensity.Override(0.55f);
            bloom.scatter.Override(0.6f);
            bloom.highQualityFiltering.Override(true);

            profile.Add<Tonemapping>(true).mode.Override(TonemappingMode.ACES);

            var vignette = profile.Add<Vignette>(true);
            vignette.intensity.Override(0.35f);
            vignette.smoothness.Override(0.45f);

            var colors = profile.Add<ColorAdjustments>(true);
            colors.contrast.Override(12f);
            colors.saturation.Override(18f);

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
