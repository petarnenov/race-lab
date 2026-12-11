using UnityEngine;

namespace RaceLab.Maze.Board
{
    // How far the creature's lower jaw is open: a quick bite after each thing it eats, and a slow breath
    // in between. Angles are in degrees; 0 is closed.
    public static class Chomp
    {
        public const float BiteSeconds = 0.18f;
        public const float BiteAngle = 38f;
        public const float BreathAngle = 4f;

        public static float JawAngle(float sinceBite, float now)
        {
            var breath = BreathAngle * (0.5f + 0.5f * Mathf.Sin(now * 2.2f));
            if (sinceBite < 0f || sinceBite >= BiteSeconds) return breath;
            return Mathf.Max(breath, BiteAngle * Mathf.Sin(Mathf.PI * sinceBite / BiteSeconds));
        }
    }
}
