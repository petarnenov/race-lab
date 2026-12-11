using UnityEngine;

namespace RaceLab.Snake.Board
{
    // The materials and colours of the board. The editor setup writes the materials into Resources so the
    // player keeps them and their shader variants. The colours follow the 2D page: green snake, amber mouse,
    // red poison.
    public sealed class BoardLook
    {
        public static readonly Color HeadColor = new Color(0.49f, 0.86f, 0.48f);
        public static readonly Color BodyColor = new Color(0.2f, 0.95f, 0.4f);
        public static readonly Color TailColor = new Color(0.1f, 0.75f, 1f);
        public static readonly Color MouseColor = new Color(0.91f, 0.64f, 0.24f);
        public static readonly Color PoisonColor = new Color(0.88f, 0.28f, 0.28f);
        public static readonly Color GridColor = new Color(0.10f, 0.45f, 0.85f);
        public static readonly Color RailColor = new Color(0.65f, 0.25f, 1.00f);
        public static readonly Color DeathColor = new Color(1.00f, 0.15f, 0.20f);

        private const string Folder = "SnakeMaterials/";

        public Material Floor { get; } = Load("Floor");
        public Material Tile { get; } = Load("Tile");
        public Material Glow { get; } = Load("Glow");
        public Material Snake { get; } = Load("Snake");
        public Material Skin { get; } = Load("Skin");
        public Material Eye { get; } = Load("Eye");
        public Material Pupil { get; } = Load("Pupil");
        public Material Mouse { get; } = Load("Mouse");
        public Material Poison { get; } = Load("Poison");
        public Material Particle { get; } = Load("Particle");

        public static Color Hdr(Color color, float intensity) => color * Mathf.Pow(2f, intensity);

        private static Material Load(string name)
        {
            var material = Resources.Load<Material>(Folder + name);
            if (material == null) throw new MissingReferenceException($"Missing material Resources/{Folder}{name}; run the board setup");
            return material;
        }
    }
}
