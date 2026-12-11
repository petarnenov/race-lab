using UnityEngine;

namespace RaceLab.Maze.Board
{
    // The camera over the maze: tilted from the bottom edge so the whole maze fits the view at any aspect,
    // swaying a little, and shaking on impact.
    public sealed class CameraRig : MonoBehaviour
    {
        private const float Pitch = 62f;
        private const float Margin = 1.6f;

        private Camera view;
        private Vector2 mazeSize;
        private float shake;

        public void Frame(Vector2 size)
        {
            view = GetComponent<Camera>();
            mazeSize = size;
        }

        public void Shake(float strength) => shake = Mathf.Max(shake, strength);

        private void LateUpdate()
        {
            if (view == null) return;
            var now = Time.time;
            var sway = Quaternion.Euler(Pitch + Mathf.Sin(now * 0.21f) * 1.2f, Mathf.Sin(now * 0.13f) * 2f, 0f);
            transform.position = sway * Vector3.back * FittingDistance();
            transform.LookAt(Vector3.zero);
            AddShake(now, Time.deltaTime);
        }

        private float FittingDistance()
        {
            var halfHeight = Mathf.Tan(view.fieldOfView * 0.5f * Mathf.Deg2Rad);
            var halfWidth = halfHeight * view.aspect;
            return Mathf.Max((mazeSize.y * 0.5f + Margin) / halfHeight, (mazeSize.x * 0.5f + Margin) / halfWidth);
        }

        private void AddShake(float now, float deltaTime)
        {
            if (shake <= 0.001f) return;
            transform.position += new Vector3(Noise(now, 0f), Noise(now, 7f), Noise(now, 13f)) * shake;
            shake = Mathf.MoveTowards(shake, 0f, deltaTime * 1.6f);
        }

        private static float Noise(float now, float seed) => (Mathf.PerlinNoise(now * 25f, seed) - 0.5f) * 2f;
    }
}
