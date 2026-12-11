using UnityEngine;

namespace RaceLab.Maze.Board
{
    // The player: a glowing orb with a light of its own, a tilted ring spinning around it and a bright
    // spark in front that shows where it is heading.
    public sealed class PlayerView : MonoBehaviour
    {
        private const float Height = 0.45f;
        private const float SparkReach = 0.42f;

        private readonly MaterialPropertyBlock block = new MaterialPropertyBlock();
        private MazeGrid grid;
        private float tickSeconds;
        private CellMotion motion;
        private Transform ring;
        private Transform spark;
        private Vector3 facing = Vector3.forward;

        public Vector3 Position => transform.localPosition;

        public void Build(MazeLayout layout, MazeGrid mazeGrid, BoardLook look)
        {
            grid = mazeGrid;
            tickSeconds = layout.TickSeconds;
            motion = new CellMotion(layout.Width);
            Glowing(Shapes.Make(PrimitiveType.Sphere, "Orb", transform, look.Glow), Vector3.one * 0.62f, 1.4f);
            ring = Glowing(Shapes.Make(PrimitiveType.Cylinder, "Ring", transform, look.Glow), new Vector3(0.9f, 0.012f, 0.9f), 0.6f).transform;
            spark = Glowing(Shapes.Make(PrimitiveType.Sphere, "Spark", transform, look.Glow), Vector3.one * 0.17f, 2.4f).transform;
            Shapes.AddPointLight(transform, BoardLook.PlayerColor, 3.5f, 2.5f);
            gameObject.SetActive(false);
        }

        public void Show(Actor player, float now)
        {
            gameObject.SetActive(true);
            motion.MoveTo(player.Cell, now);
            spark.gameObject.SetActive(player.Heading != Vector2Int.zero);
            if (player.Heading != Vector2Int.zero) facing = MazeGrid.Facing(player.Heading);
        }

        private void Update()
        {
            if (motion == null) return;
            var now = Time.time;
            transform.localPosition = grid.ToWorld(motion.PositionAt(now, tickSeconds), Height + 0.05f * Mathf.Sin(now * 5f));
            ring.localRotation = Quaternion.Euler(70f, now * 160f, 0f);
            spark.localPosition = Vector3.Lerp(spark.localPosition, facing * SparkReach, 1f - Mathf.Exp(-18f * Time.deltaTime));
        }

        private GameObject Glowing(GameObject part, Vector3 scale, float intensity)
        {
            Shapes.Place(part, Vector3.zero, scale);
            Shapes.Tint(part.GetComponent<Renderer>(), block, BoardLook.PlayerColor, BoardLook.Hdr(BoardLook.PlayerColor, intensity));
            return part;
        }
    }
}
