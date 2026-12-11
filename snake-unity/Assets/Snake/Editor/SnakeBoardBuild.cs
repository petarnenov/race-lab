using System;
using RaceLab.Snake.Board;
using UnityEditor;
using UnityEditor.Build.Reporting;
using UnityEditor.SceneManagement;
using UnityEngine;
using UnityEngine.Rendering;
using UnityEngine.Rendering.Universal;

namespace RaceLab.Snake.Editor
{
    // Builds the 3D snake board as a WebGL player. Run from the command line with
    //   Unity -batchmode -quit -projectPath snake-unity -buildTarget WebGL -executeMethod RaceLab.Snake.Editor.SnakeBoardBuild.BuildBoard
    public static class SnakeBoardBuild
    {
        public const string ProductName = "RaceLabSnake3D";
        private const string Scene = "Assets/Scenes/SnakeBoard.unity";
        private const string Output = "Builds/WebGL";
        private static readonly Color Night = new Color(0.012f, 0.016f, 0.035f);

        [MenuItem("Race Lab/Build 3D snake board (WebGL)")]
        public static void BuildBoard()
        {
            var look = BoardAssets.WriteAll();
            SaveScene(look);
            ApplyPlayerSettings();
            Build();
        }

        private static void SaveScene(VolumeProfile look)
        {
            var scene = EditorSceneManager.NewScene(NewSceneSetup.EmptyScene, NewSceneMode.Single);
            AddCamera();
            AddMoonlight();
            var volume = new GameObject("Look").AddComponent<Volume>();
            volume.isGlobal = true;
            volume.sharedProfile = look;
            new GameObject(SnakeBoard.ReceiverName).AddComponent<SnakeBoard>();
            SetAtmosphere();
            System.IO.Directory.CreateDirectory("Assets/Scenes");
            if (!EditorSceneManager.SaveScene(scene, Scene)) throw new InvalidOperationException($"Could not save {Scene}");
        }

        private static void AddCamera()
        {
            var camera = new GameObject("Main Camera").AddComponent<Camera>();
            camera.tag = "MainCamera";
            camera.clearFlags = CameraClearFlags.SolidColor;
            camera.backgroundColor = Night;
            camera.fieldOfView = 42f;
            camera.nearClipPlane = 0.3f;
            camera.farClipPlane = 200f;
            camera.allowHDR = true;
            camera.allowMSAA = true;
            camera.transform.position = new Vector3(0f, 23f, -17.5f);
            camera.transform.LookAt(Vector3.zero);
            var data = camera.gameObject.AddComponent<UniversalAdditionalCameraData>();
            data.renderPostProcessing = true;
            data.antialiasing = AntialiasingMode.FastApproximateAntialiasing;
        }

        private static void AddMoonlight()
        {
            var light = new GameObject("Moonlight").AddComponent<Light>();
            light.type = LightType.Directional;
            light.color = new Color(0.55f, 0.65f, 1f);
            light.intensity = 0.7f;
            light.shadows = LightShadows.Soft;
            light.shadowStrength = 0.85f;
            light.transform.rotation = Quaternion.Euler(55f, -35f, 0f);
        }

        private static void SetAtmosphere()
        {
            RenderSettings.skybox = null;
            RenderSettings.ambientMode = AmbientMode.Trilight;
            RenderSettings.ambientSkyColor = new Color(0.12f, 0.1f, 0.28f);
            RenderSettings.ambientEquatorColor = new Color(0.05f, 0.08f, 0.16f);
            RenderSettings.ambientGroundColor = new Color(0.02f, 0.02f, 0.04f);
            RenderSettings.fog = true;
            RenderSettings.fogMode = FogMode.ExponentialSquared;
            RenderSettings.fogColor = Night;
            RenderSettings.fogDensity = 0.018f;
        }

        private static void ApplyPlayerSettings()
        {
            PlayerSettings.productName = ProductName;
            PlayerSettings.companyName = "race-lab";
            PlayerSettings.runInBackground = true;
            PlayerSettings.colorSpace = ColorSpace.Linear;
            PlayerSettings.WebGL.compressionFormat = WebGLCompressionFormat.Disabled;
            PlayerSettings.WebGL.decompressionFallback = false;
            PlayerSettings.WebGL.nameFilesAsHashes = false;
            PlayerSettings.WebGL.template = "APPLICATION:Minimal";
            PlayerSettings.defaultWebScreenWidth = 640;
            PlayerSettings.defaultWebScreenHeight = 480;
        }

        private static void Build()
        {
            BuildReport report = BuildPipeline.BuildPlayer(new BuildPlayerOptions
            {
                scenes = new[] { Scene },
                locationPathName = Output,
                target = BuildTarget.WebGL,
                options = BuildOptions.None,
            });
            Debug.Log($"Build {Output}: {report.summary.result}, {report.summary.totalErrors} errors");
            if (Application.isBatchMode && report.summary.result != BuildResult.Succeeded) EditorApplication.Exit(1);
        }
    }
}
