using System.Collections.Generic;
using UnityEngine;

namespace RaceLab.Slither.Board
{
    // Draws a snake as a chain of glossy spheres in bands of its colour, with a bigger head and two eyes
    // that look where it is going. A boosting snake glows brighter.
    public sealed class SnakeDrawer
    {
        private const int BandLength = 3;

        private readonly BoardLook look;
        private readonly InstancedBatch light = new InstancedBatch();
        private readonly InstancedBatch dark = new InstancedBatch();
        private readonly InstancedBatch eyes = new InstancedBatch();
        private readonly InstancedBatch pupils = new InstancedBatch();

        public SnakeDrawer(BoardLook look)
        {
            this.look = look;
        }

        public void Draw(SnakeState snake, IReadOnlyList<Vector2> points, float time)
        {
            light.Clear();
            dark.Clear();
            eyes.Clear();
            pupils.Clear();
            var width = snake.Width;
            for (var index = points.Count - 1; index >= 1; index--)
            {
                var band = (index / BandLength) % 2 == 0 ? light : dark;
                band.Add(ArenaSpace.ToWorld(points[index], width), width * 2f);
            }
            light.Add(ArenaSpace.ToWorld(points[0], width * 1.1f), width * 2.3f);
            AddEyes(points, width);

            var glow = snake.Boost ? 0.4f + 0.3f * Mathf.Sin(time * 18f) : -2.2f;
            light.Draw(look.Sphere, look.Body, Palette.Hue(snake.Hue), Palette.Glow(Palette.Hue(snake.Hue), glow));
            dark.Draw(look.Sphere, look.Body, Palette.Stripe(snake.Hue), Palette.Glow(Palette.Stripe(snake.Hue), glow - 0.5f));
            eyes.Draw(look.Sphere, look.Eye, Color.white, Palette.Glow(Color.white, -1.5f));
            pupils.Draw(look.Sphere, look.Pupil, Color.black, Color.black);
        }

        private void AddEyes(IReadOnlyList<Vector2> points, float width)
        {
            var forward = points.Count > 1 ? (points[0] - points[1]).normalized : Vector2.right;
            if (forward == Vector2.zero) forward = Vector2.right;
            var left = new Vector2(-forward.y, forward.x);
            foreach (var side in new[] { 1f, -1f })
            {
                var eye = points[0] + forward * width * 0.55f + left * side * width * 0.55f;
                eyes.Add(ArenaSpace.ToWorld(eye, width * 1.75f), width * 0.85f);
                pupils.Add(ArenaSpace.ToWorld(eye + forward * width * 0.22f, width * 1.95f), width * 0.45f);
            }
        }
    }
}
