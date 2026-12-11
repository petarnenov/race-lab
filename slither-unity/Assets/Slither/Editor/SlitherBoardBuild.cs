using System;
using RaceLab.Slither.Board;
using UnityEditor;
using UnityEditor.Build.Reporting;
using UnityEditor.SceneManagement;
using UnityEngine;
using UnityEngine.Rendering;
using UnityEngine.Rendering.Universal;

namespace RaceLab.Slither.Editor
{
    // Builds the slither board as a WebGL player. Run from the command line with
    //   Unity -batchmode -quit -projectPath slither-unity -buildTarget WebGL -executeMethod RaceLab.Slither.Editor.SlitherBoardBuild.BuildBoard
    public static class SlitherBoardBuild
    {
        public const string ProductName = "RaceLabSlither";
        private const string Scene = "Assets/Scenes/SlitherBoard.unity";
        private const string Output = "Builds/WebGL";
        private static readonly Color Night = new Color(0.015f, 0.02f, 0.04f);

        [MenuItem("Race Lab/Build slither board (WebGL)")]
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
            AddSun();
            var volume = new GameObject("Look").AddComponent<Volume>();
            volume.isGlobal = true;
            volume.sharedProfile = look;
            new GameObject(SlitherBoard.ReceiverName).AddComponent<SlitherBoard>();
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
            camera.fieldOfView = 50f;
            camera.nearClipPlane = 0.3f;
            camera.farClipPlane = 400f;
            camera.allowHDR = true;
            camera.allowMSAA = true;
            camera.transform.position = new Vector3(0f, 100f, -55f);
            camera.transform.LookAt(Vector3.zero);
            var data = camera.gameObject.AddComponent<UniversalAdditionalCameraData>();
            data.renderPostProcessing = true;
            data.antialiasing = AntialiasingMode.FastApproximateAntialiasing;
        }

        private static void AddSun()
        {
            var light = new GameObject("Sun").AddComponent<Light>();
            light.type = LightType.Directional;
            light.color = new Color(0.9f, 0.92f, 1f);
            light.intensity = 1.1f;
            light.shadows = LightShadows.Soft;
            light.shadowStrength = 0.6f;
            light.transform.rotation = Quaternion.Euler(60f, -30f, 0f);
        }

        private static void SetAtmosphere()
        {
            RenderSettings.skybox = null;
            RenderSettings.ambientMode = AmbientMode.Trilight;
            RenderSettings.ambientSkyColor = new Color(0.28f, 0.3f, 0.45f);
            RenderSettings.ambientEquatorColor = new Color(0.12f, 0.14f, 0.22f);
            RenderSettings.ambientGroundColor = new Color(0.04f, 0.04f, 0.06f);
            RenderSettings.fog = false;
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
            PlayerSettings.defaultWebScreenWidth = 800;
            PlayerSettings.defaultWebScreenHeight = 560;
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
