using UnityEngine;

namespace RaceLab.Slither.Board
{
    // The colours of snakes and food: twelve hues round the colour wheel, as the server numbers them.
    public static class Palette
    {
        public const int Hues = 12;
        public static readonly Color Wall = new Color(1f, 0.18f, 0.3f);
        public static readonly Color Floor = new Color(0.05f, 0.07f, 0.11f);

        public static Color Hue(int hue) => Color.HSVToRGB(Mathf.Repeat(hue, Hues) / (float)Hues, 0.72f, 1f);

        public static Color Stripe(int hue) => Color.HSVToRGB(Mathf.Repeat(hue, Hues) / (float)Hues, 0.85f, 0.62f);

        // An HDR colour: the base colour made brighter by stops, for emission that blooms.
        public static Color Glow(Color color, float stops)
        {
            var scale = Mathf.Pow(2f, stops);
            return new Color(color.r * scale, color.g * scale, color.b * scale, 1f);
        }
    }
}
