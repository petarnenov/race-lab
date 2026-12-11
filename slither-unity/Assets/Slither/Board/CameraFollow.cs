using UnityEngine;

namespace RaceLab.Slither.Board
{
    // Keeps the player's snake in the middle of the view from above and a little behind, higher as the
    // snake grows; without a snake it shows the whole arena. The wheel zooms.
    public sealed class CameraFollow : MonoBehaviour
    {
        private const float BaseHeight = 24f;
        private const float HeightPerWidth = 22f;
        private const float BackShare = 0.55f;
        private const float MinZoom = 0.5f;
        private const float MaxZoom = 2.2f;

        private float zoom = 1f;
        private Vector3 velocity;

        public void Follow(Vector3? head, float width, float arenaRadius, float deltaTime)
        {
            zoom = Mathf.Clamp(zoom * Mathf.Pow(0.9f, Input.mouseScrollDelta.y), MinZoom, MaxZoom);
            var focus = head ?? Vector3.zero;
            var height = head.HasValue ? (BaseHeight + (width - 0.45f) * HeightPerWidth) * zoom : arenaRadius * 2.1f * zoom;
            var goal = focus + new Vector3(0f, height, -height * BackShare);
            transform.position = Vector3.SmoothDamp(transform.position, goal, ref velocity, head.HasValue ? 0.12f : 0.6f, Mathf.Infinity, deltaTime);
            transform.rotation = Quaternion.LookRotation(focus - goal, Vector3.forward);
        }
    }
}
