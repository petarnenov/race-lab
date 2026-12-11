using UnityEngine;

namespace RaceLab.Maze.Board
{
    // A chaser: a hovering drone with a domed light and a spinning rotor ring in its own colour, and two
    // eyes looking where it goes. Frightened it turns pale blue and flickers as the fright runs out;
    // eaten only its eyes and a dim rotor fly home.
    public sealed class ChaserView : MonoBehaviour
    {
        private const float Height = 0.55f;
        private const int FlickerTicks = 10;

        private readonly MaterialPropertyBlock block = new MaterialPropertyBlock();
        private MazeGrid grid;
        private float tickSeconds;
        private CellMotion motion;
        private Color color;
        private Renderer body;
        private Renderer dome;
        private Renderer rotor;
        private Transform eyes;
        private Quaternion facing = Quaternion.identity;
        private bool flickers;
        private float phase;

        public ChaserMode Mode { get; private set; }
        public Color Color => color;
        public Vector3 Position => transform.localPosition;

        public void Build(string id, MazeLayout layout, MazeGrid mazeGrid, BoardLook look)
        {
            grid = mazeGrid;
            tickSeconds = layout.TickSeconds;
            motion = new CellMotion(layout.Width);
            color = BoardLook.ChaserColor(id);
            phase = Random.value * Mathf.PI * 2f;
            body = Part(PrimitiveType.Sphere, "Body", look.Drone, Vector3.zero, new Vector3(0.72f, 0.4f, 0.72f));
            dome = Part(PrimitiveType.Sphere, "Dome", look.Glow, Vector3.up * 0.14f, new Vector3(0.36f, 0.26f, 0.36f));
            rotor = Part(PrimitiveType.Cylinder, "Rotor", look.Glow, Vector3.zero, new Vector3(0.98f, 0.012f, 0.98f));
            eyes = new GameObject("Eyes").transform;
            eyes.SetParent(transform, false);
            foreach (var side in new[] { -1f, 1f }) AddEye(look, side);
            gameObject.SetActive(false);
        }

        public void Show(Chaser chaser, int frightenedTicks, float now)
        {
            gameObject.SetActive(true);
            Mode = chaser.Mode;
            flickers = Mode == ChaserMode.Frightened && frightenedTicks <= FlickerTicks;
            motion.MoveTo(chaser.Body.Cell, now);
            if (chaser.Body.Heading != Vector2Int.zero) facing = Quaternion.LookRotation(MazeGrid.Facing(chaser.Body.Heading));
            var hasBody = Mode != ChaserMode.Eaten;
            body.enabled = hasBody;
            dome.enabled = hasBody;
        }

        private void Update()
        {
            if (motion == null) return;
            var now = Time.time;
            var hover = Height + 0.08f * Mathf.Sin(now * 3f + phase);
            transform.localPosition = grid.ToWorld(motion.PositionAt(now, tickSeconds), hover);
            rotor.transform.localRotation = Quaternion.Euler(0f, now * 540f, 0f);
            eyes.localRotation = Quaternion.Slerp(eyes.localRotation, facing, 1f - Mathf.Exp(-14f * Time.deltaTime));
            Paint(now);
        }

        private void Paint(float now)
        {
            var shade = ShadeAt(now);
            var glow = Mode == ChaserMode.Eaten ? 0.15f : 1.2f;
            Shapes.Tint(body, block, shade * 0.55f, BoardLook.Hdr(shade, -1.5f));
            Shapes.Tint(dome, block, shade, BoardLook.Hdr(shade, glow));
            Shapes.Tint(rotor, block, shade, BoardLook.Hdr(shade, glow - 0.4f));
        }

        private Color ShadeAt(float now)
        {
            if (Mode == ChaserMode.Eaten) return color * 0.35f;
            if (Mode != ChaserMode.Frightened) return color;
            return flickers && Mathf.Repeat(now * 6f, 1f) < 0.5f ? BoardLook.FlickerColor : BoardLook.FrightenedColor;
        }

        private void AddEye(BoardLook look, float side)
        {
            var white = Shapes.Place(Shapes.Make(PrimitiveType.Sphere, "Eye", eyes, look.Eye),
                new Vector3(side * 0.14f, 0.06f, 0.3f), Vector3.one * 0.17f);
            Shapes.Place(Shapes.Make(PrimitiveType.Sphere, "Pupil", white.transform, look.Pupil),
                new Vector3(0f, 0f, 0.38f), Vector3.one * 0.5f);
        }

        private Renderer Part(PrimitiveType type, string partName, Material material, Vector3 position, Vector3 scale) =>
            Shapes.Place(Shapes.Make(type, partName, transform, material), position, scale).GetComponent<Renderer>();
    }
}
