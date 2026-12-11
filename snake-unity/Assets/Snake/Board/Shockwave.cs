using UnityEngine;

namespace RaceLab.Snake.Board
{
    // A flat glowing disc that races outward over the floor and fades, then removes itself.
    public sealed class Shockwave : MonoBehaviour
    {
        private const float Seconds = 0.7f;
        private const float MaxRadius = 6f;

        private readonly MaterialPropertyBlock block = new MaterialPropertyBlock();
        private Renderer disc;
        private Color color;
        private float startedAt;

        public void Begin(Color ringColor)
        {
            color = ringColor;
            disc = GetComponent<Renderer>();
            startedAt = Time.time;
            Update();
        }

        private void Update()
        {
            var t = (Time.time - startedAt) / Seconds;
            if (t >= 1f)
            {
                Destroy(gameObject);
                return;
            }
            var radius = Mathf.Lerp(0.3f, MaxRadius, 1f - (1f - t) * (1f - t));
            transform.localScale = new Vector3(radius * 2f, 0.004f, radius * 2f);
            var fade = (1f - t) * (1f - t);
            Shapes.Tint(disc, block, color * fade * 0.3f, BoardLook.Hdr(color, 0.5f) * fade * 0.4f);
        }
    }
}
