using System;
using RaceLab.Chess.Client;
using RaceLab.Chess.Server;
using UnityEditor;
using UnityEditor.Build.Reporting;
using UnityEditor.SceneManagement;
using UnityEngine;

namespace RaceLab.Chess.Editor
{
    // Builds the two players of the chess game. Run from the command line with
    //   Unity -batchmode -quit -projectPath chess-unity -buildTarget OSXUniversal|Linux64 -executeMethod RaceLab.Chess.Editor.ChessBuild.BuildEngine
    //   Unity -batchmode -quit -projectPath chess-unity -buildTarget WebGL -executeMethod RaceLab.Chess.Editor.ChessBuild.BuildBoard
    public static class ChessBuild
    {
        public const string ProductName = "RaceLabChess";
        private const string EngineScene = "Assets/Scenes/ChessEngine.unity";
        private const string BoardScene = "Assets/Scenes/ChessBoard.unity";
        private const string EngineDirectory = "Builds/Engine/";
        private const string BoardOutput = "Builds/WebGL";

        // The engine is built for the platform of the editor, which is the platform the server runs on.
        [MenuItem("Race Lab/Build chess engine (headless, this platform)")]
        public static void BuildEngine()
        {
            SaveSceneWith<ChessServerHost>(EngineScene, "ChessEngine");
            ApplyCommonSettings();
            if (Application.platform == RuntimePlatform.LinuxEditor)
                Build(EngineScene, EngineDirectory + ProductName + ".x86_64", BuildTarget.StandaloneLinux64);
            else
                Build(EngineScene, EngineDirectory + ProductName + ".app", BuildTarget.StandaloneOSX);
        }

        [MenuItem("Race Lab/Build chess board (WebGL)")]
        public static void BuildBoard()
        {
            SaveSceneWith<ChessBoardView>(BoardScene, "ChessBoard");
            ApplyCommonSettings();
            PlayerSettings.WebGL.compressionFormat = WebGLCompressionFormat.Disabled;
            PlayerSettings.WebGL.decompressionFallback = false;
            PlayerSettings.WebGL.nameFilesAsHashes = false;
            PlayerSettings.WebGL.template = "APPLICATION:Minimal";
            PlayerSettings.defaultWebScreenWidth = 760;
            PlayerSettings.defaultWebScreenHeight = 560;
            Build(BoardScene, BoardOutput, BuildTarget.WebGL);
        }

        private static void ApplyCommonSettings()
        {
            PlayerSettings.productName = ProductName;
            PlayerSettings.companyName = "race-lab";
            PlayerSettings.runInBackground = true;
        }

        // The scene holds one object with the component; the bridge sends page messages to that name.
        private static void SaveSceneWith<T>(string path, string objectName) where T : Component
        {
            var scene = EditorSceneManager.NewScene(NewSceneSetup.EmptyScene, NewSceneMode.Single);
            var camera = new GameObject("Main Camera").AddComponent<Camera>();
            camera.clearFlags = CameraClearFlags.SolidColor;
            camera.backgroundColor = new Color32(0x10, 0x15, 0x1C, 0xFF);
            new GameObject(objectName).AddComponent<T>();
            System.IO.Directory.CreateDirectory("Assets/Scenes");
            if (!EditorSceneManager.SaveScene(scene, path)) throw new InvalidOperationException($"Could not save {path}");
        }

        private static void Build(string scene, string output, BuildTarget target)
        {
            BuildReport report = BuildPipeline.BuildPlayer(new BuildPlayerOptions
            {
                scenes = new[] { scene },
                locationPathName = output,
                target = target,
                options = BuildOptions.None,
            });
            Debug.Log($"Build {output}: {report.summary.result}, {report.summary.totalErrors} errors");
            if (Application.isBatchMode && report.summary.result != BuildResult.Succeeded) EditorApplication.Exit(1);
        }
    }
}
