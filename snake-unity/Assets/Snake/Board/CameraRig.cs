using UnityEngine;

namespace RaceLab.Snake.Board
{
    // A slow cinematic sway over the arena that leans toward the snake's head, with a shake on impact.
    public sealed class CameraRig : MonoBehaviour
    {
        private static readonly Vector3 Home = new Vector3(0f, 23f, -17.5f);
        private static readonly Vector3 Focus = new Vector3(0f, 0f, -0.8f);

        private Vector3 lean;
        private float shake;

        public void Shake(float strength) => shake = Mathf.Max(shake, strength);

        public void Follow(Vector3 head, float deltaTime)
        {
            lean = Vector3.Lerp(lean, head * 0.07f, deltaTime * 1.5f);
            var now = Time.time;
            var sway = Quaternion.Euler(0f, Mathf.Sin(now * 0.13f) * 5f, 0f);
            var bob = Vector3.up * Mathf.Sin(now * 0.4f) * 0.25f;
            transform.position = sway * Home + bob + lean;
            transform.LookAt(Focus + lean * 0.6f);
            if (shake <= 0.001f) return;
            transform.position += new Vector3(Noise(now, 0f), Noise(now, 7f), Noise(now, 13f)) * shake;
            shake = Mathf.MoveTowards(shake, 0f, deltaTime * 1.6f);
        }

        private static float Noise(float now, float seed) => (Mathf.PerlinNoise(now * 25f, seed) - 0.5f) * 2f;
    }
}
