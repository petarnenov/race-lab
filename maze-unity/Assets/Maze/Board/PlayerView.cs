using UnityEngine;

namespace RaceLab.Maze.Board
{
    // The player: a round rose-coloured critter with two eyes on top, a glowing antenna and a lower jaw full
    // of small teeth. It turns to face where it goes, waddles as it walks and bites whatever it eats.
    public sealed class PlayerView : MonoBehaviour
    {
        private const float Height = 0.42f;
        private const float TurnSpeed = 14f;

        private readonly MaterialPropertyBlock block = new MaterialPropertyBlock();
        private MazeGrid grid;
        private float tickSeconds;
        private CellMotion motion;
        private Transform creature;
        private Transform jaw;
        private Transform antennaTip;
        private Vector3 facing = Vector3.forward;
        private bool walking;
        private float lastBite = float.NegativeInfinity;

        public Vector3 Position => transform.localPosition;

        public Vector3 Facing => facing;

        public void Build(MazeLayout layout, MazeGrid mazeGrid, BoardLook look)
        {
            grid = mazeGrid;
            tickSeconds = layout.TickSeconds;
            motion = new CellMotion(layout.Width);
            creature = new GameObject("Creature").transform;
            creature.SetParent(transform, false);
            BuildHead(look);
            BuildJaw(look);
            BuildEyes(look);
            BuildAntenna(look);
            Shapes.AddPointLight(transform, BoardLook.PlayerColor, 3.5f, 2.5f);
            gameObject.SetActive(false);
        }

        public void Show(Actor player, float now)
        {
            gameObject.SetActive(true);
            motion.MoveTo(player.Cell, now);
            walking = player.Heading != Vector2Int.zero;
            if (walking) facing = MazeGrid.Facing(player.Heading);
        }

        public void Bite() => lastBite = Time.time;

        private void Update()
        {
            if (motion == null) return;
            var now = Time.time;
            var step = walking ? Mathf.Sin(now * 18f) : 0f;
            transform.localPosition = grid.ToWorld(motion.PositionAt(now, tickSeconds), Height + 0.04f * Mathf.Abs(step));
            var heading = Quaternion.LookRotation(facing) * Quaternion.Euler(0f, 0f, 7f * step);
            creature.localRotation = Quaternion.Slerp(creature.localRotation, heading, 1f - Mathf.Exp(-TurnSpeed * Time.deltaTime));
            jaw.localRotation = Quaternion.Euler(Chomp.JawAngle(now - lastBite, now), 0f, 0f);
            antennaTip.localPosition = new Vector3(0.04f * Mathf.Sin(now * 6f), 0.5f, -0.06f);
        }

        private void BuildHead(BoardLook look)
        {
            Tinted(Part(PrimitiveType.Sphere, "Head", creature, look.Drone, new Vector3(0f, 0.04f, 0f), new Vector3(0.7f, 0.56f, 0.7f)), BoardLook.PlayerColor, -0.5f);
            Part(PrimitiveType.Sphere, "Throat", creature, look.Pupil, new Vector3(0f, -0.08f, 0.22f), new Vector3(0.44f, 0.16f, 0.26f));
            foreach (var x in new[] { -0.12f, 0f, 0.12f }) Tooth(look, creature, new Vector3(x, -0.04f, 0.3f));
        }

        // The lower jaw hangs from a hinge at the back of the head, so opening it swings its front down.
        private void BuildJaw(BoardLook look)
        {
            jaw = new GameObject("Jaw").transform;
            jaw.SetParent(creature, false);
            jaw.localPosition = new Vector3(0f, -0.1f, -0.08f);
            Tinted(Part(PrimitiveType.Sphere, "Chin", jaw, look.Drone, new Vector3(0f, -0.04f, 0.16f), new Vector3(0.6f, 0.22f, 0.6f)), BoardLook.PlayerColor, -0.8f);
            foreach (var x in new[] { -0.08f, 0.08f }) Tooth(look, jaw, new Vector3(x, 0.05f, 0.36f));
        }

        private void BuildEyes(BoardLook look)
        {
            foreach (var side in new[] { -1f, 1f })
            {
                var eye = Part(PrimitiveType.Sphere, "Eye", creature, look.Eye, new Vector3(0.14f * side, 0.3f, 0.14f), Vector3.one * 0.2f);
                Part(PrimitiveType.Sphere, "Pupil", eye.transform, look.Pupil, new Vector3(0f, 0.05f, 0.38f), Vector3.one * 0.5f);
            }
        }

        private void BuildAntenna(BoardLook look)
        {
            Tinted(Part(PrimitiveType.Cylinder, "Stalk", creature, look.Drone, new Vector3(0f, 0.4f, -0.06f), new Vector3(0.025f, 0.1f, 0.025f)), BoardLook.PlayerColor, -1f);
            antennaTip = Tinted(Part(PrimitiveType.Sphere, "Tip", creature, look.Glow, new Vector3(0f, 0.5f, -0.06f), Vector3.one * 0.1f), BoardLook.PlayerColor, 2f).transform;
        }

        private void Tooth(BoardLook look, Transform parent, Vector3 position)
        {
            var tooth = Part(PrimitiveType.Cube, "Tooth", parent, look.Eye, position, new Vector3(0.06f, 0.06f, 0.03f));
            tooth.transform.localRotation = Quaternion.Euler(0f, 0f, 45f);
        }

        private static GameObject Part(PrimitiveType type, string partName, Transform parent, Material material, Vector3 position, Vector3 scale) =>
            Shapes.Place(Shapes.Make(type, partName, parent, material), position, scale);

        private GameObject Tinted(GameObject part, Color color, float glow)
        {
            Shapes.Tint(part.GetComponent<Renderer>(), block, color, BoardLook.Hdr(color, glow));
            return part;
        }
    }
}
