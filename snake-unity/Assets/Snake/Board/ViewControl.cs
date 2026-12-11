using UnityEngine;

namespace RaceLab.Snake.Board
{
    public enum CameraMode
    {
        Overview,
        Chase,
    }

    // What the player asked of the camera: how close it is, how far it is turned around the arena and how
    // steeply it looks down, and whether it watches the whole arena or rides behind the snake's head.
    public sealed class ViewControl
    {
        public const float MinZoom = 0.35f;
        public const float MaxZoom = 1.6f;
        public const float MinPitch = 25f;
        public const float MaxPitch = 88f;
        public const float DefaultPitch = 54f;

        private const float ZoomStep = 0.12f;
        private const float YawPerPixel = 0.25f;
        private const float PitchPerPixel = 0.18f;

        public float Zoom { get; private set; } = 1f;
        public float Yaw { get; private set; }
        public float Pitch { get; private set; } = DefaultPitch;
        public CameraMode Mode { get; private set; } = CameraMode.Overview;

        // How far the overview has moved from the whole arena toward the head: 0 at the default zoom or
        // farther, 1 at the closest zoom.
        public float CloseUp => Mathf.InverseLerp(1f, MinZoom, Zoom);

        // Positive steps zoom in, negative steps zoom out.
        public void ZoomBy(float steps) => Zoom = Mathf.Clamp(Zoom * Mathf.Pow(1f - ZoomStep, steps), MinZoom, MaxZoom);

        public void Orbit(Vector2 dragPixels)
        {
            Yaw = Mathf.Repeat(Yaw + dragPixels.x * YawPerPixel + 180f, 360f) - 180f;
            Pitch = Mathf.Clamp(Pitch - dragPixels.y * PitchPerPixel, MinPitch, MaxPitch);
        }

        public void ToggleMode() => Mode = Mode == CameraMode.Overview ? CameraMode.Chase : CameraMode.Overview;

        public void Reset()
        {
            Zoom = 1f;
            Yaw = 0f;
            Pitch = DefaultPitch;
            Mode = CameraMode.Overview;
        }
    }
}
