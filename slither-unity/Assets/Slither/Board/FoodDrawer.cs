using System.Collections.Generic;
using UnityEngine;

namespace RaceLab.Slither.Board
{
    // Draws the food as softly pulsing glowing pearls, one instanced batch per hue.
    public sealed class FoodDrawer
    {
        private readonly BoardLook look;
        private readonly InstancedBatch[] batches = new InstancedBatch[Palette.Hues];

        public FoodDrawer(BoardLook look)
        {
            this.look = look;
            for (var hue = 0; hue < batches.Length; hue++) batches[hue] = new InstancedBatch();
        }

        public void Draw(IReadOnlyList<Food> food, float time)
        {
            foreach (var batch in batches) batch.Clear();
            for (var index = 0; index < food.Count; index++)
            {
                var item = food[index];
                var pulse = 1f + 0.18f * Mathf.Sin(time * 3f + index * 1.7f);
                var diameter = (0.32f + 0.14f * Mathf.Min(item.Value, 6)) * pulse;
                batches[(int)Mathf.Repeat(item.Hue, Palette.Hues)].Add(ArenaSpace.ToWorld(item.Position, diameter * 0.6f), diameter);
            }
            for (var hue = 0; hue < batches.Length; hue++)
            {
                batches[hue].Draw(look.Sphere, look.Food, Palette.Hue(hue), Palette.Glow(Palette.Hue(hue), 0.6f));
            }
        }
    }
}
