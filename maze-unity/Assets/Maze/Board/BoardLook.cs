using System.Collections.Generic;
using UnityEngine;

namespace RaceLab.Maze.Board
{
    // The materials and colours of the board. The editor setup writes the materials into Resources so the
    // player keeps them and their shader variants.
    public sealed class BoardLook
    {
        public static readonly Color WallColor = new Color(0.05f, 0.06f, 0.14f);
        public static readonly Color EdgeColor = new Color(0.2f, 0.55f, 1f);
        public static readonly Color DoorColor = new Color(1f, 0.45f, 0.8f);
        public static readonly Color PelletColor = new Color(1f, 0.9f, 0.65f);
        public static readonly Color PowerColor = new Color(0.55f, 1f, 0.95f);
        public static readonly Color PlayerColor = new Color(1f, 0.42f, 0.58f);
        public static readonly Color FrightenedColor = new Color(0.6f, 0.78f, 1f);
        public static readonly Color FlickerColor = new Color(0.95f, 0.97f, 1f);
        public static readonly Color DeathColor = new Color(1f, 0.15f, 0.2f);

        private static readonly Color UnknownChaserColor = Color.gray;
        private static readonly Dictionary<string, Color> ChaserColors = new Dictionary<string, Color>
        {
            { "ember", new Color(1f, 0.38f, 0.12f) },
            { "tide", new Color(0.15f, 0.5f, 1f) },
            { "moss", new Color(0.3f, 0.85f, 0.25f) },
            { "dusk", new Color(0.6f, 0.3f, 1f) },
        };

        private const string Folder = "MazeMaterials/";

        public Material Floor { get; } = Load("Floor");
        public Material Wall { get; } = Load("Wall");
        public Material Glow { get; } = Load("Glow");
        public Material Drone { get; } = Load("Drone");
        public Material Eye { get; } = Load("Eye");
        public Material Pupil { get; } = Load("Pupil");
        public Material Particle { get; } = Load("Particle");

        public static Color ChaserColor(string id) => ChaserColors.TryGetValue(id, out var color) ? color : UnknownChaserColor;

        public static Color Hdr(Color color, float intensity) => color * Mathf.Pow(2f, intensity);

        private static Material Load(string name)
        {
            var material = Resources.Load<Material>(Folder + name);
            if (material == null) throw new MissingReferenceException($"Missing material Resources/{Folder}{name}; run the board setup");
            return material;
        }
    }
}
