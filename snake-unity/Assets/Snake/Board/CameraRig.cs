using UnityEngine;

namespace RaceLab.Snake.Board
{
    // The camera over the arena. In the overview it sways slowly, can be zoomed and turned, and leans
    // toward the snake's head as it zooms in; in the chase view it rides behind the head. Both shake on
    // impact. The wheel or +/- zoom, a mouse drag turns the view, C switches the mode and R resets it.
    public sealed class CameraRig : MonoBehaviour
    {
        private const float OverviewDistance = 28.9f;
        private const float Smoothing = 6f;
        private static readonly Vector3 ArenaFocus = new Vector3(0f, 0f, -0.8f);

        private readonly ViewControl view = new ViewControl();
        private float zoom = 1f;
        private float yaw;
        private float pitch = ViewControl.DefaultPitch;
        private Vector3 focus = ArenaFocus;
        private float shake;
        private Vector3 lastMouse;

        public CameraMode Mode => view.Mode;

        public void Shake(float strength) => shake = Mathf.Max(shake, strength);

        public void Follow(Vector3 head, Vector3 facing, float deltaTime)
        {
            ReadInput();
            var ease = 1f - Mathf.Exp(-Smoothing * deltaTime);
            zoom = Mathf.Lerp(zoom, view.Zoom, ease);
            yaw = Mathf.LerpAngle(yaw, view.Yaw, ease);
            pitch = Mathf.Lerp(pitch, view.Pitch, ease);

            if (view.Mode == CameraMode.Chase) Chase(head, facing, ease);
            else Overview(head, ease);
            AddShake(deltaTime);
        }

        private void Overview(Vector3 head, float ease)
        {
            var now = Time.time;
            focus = Vector3.Lerp(focus, Vector3.Lerp(ArenaFocus, head, view.CloseUp), ease);
            var turn = Quaternion.Euler(pitch, yaw + Mathf.Sin(now * 0.13f) * 5f, 0f);
            var bob = Vector3.up * Mathf.Sin(now * 0.4f) * 0.25f * zoom;
            transform.position = focus + turn * Vector3.back * (OverviewDistance * zoom) + bob;
            transform.LookAt(focus);
        }

        private void Chase(Vector3 head, Vector3 facing, float ease)
        {
            var behind = Quaternion.Euler(0f, yaw, 0f) * facing;
            var height = Mathf.Lerp(2.5f, 9f, Mathf.InverseLerp(ViewControl.MinPitch, ViewControl.MaxPitch, pitch));
            var target = head - behind * (5.5f * zoom) + Vector3.up * (height * zoom);
            transform.position = Vector3.Lerp(transform.position, target, ease);
            focus = Vector3.Lerp(focus, head + facing * 4f, ease);
            transform.LookAt(focus);
        }

        private void ReadInput()
        {
            var scroll = Input.mouseScrollDelta.y;
            if (Mathf.Abs(scroll) > 0.01f) view.ZoomBy(Mathf.Sign(scroll));
            if (Input.GetKeyDown(KeyCode.Equals) || Input.GetKeyDown(KeyCode.Plus) || Input.GetKeyDown(KeyCode.KeypadPlus)) view.ZoomBy(1f);
            if (Input.GetKeyDown(KeyCode.Minus) || Input.GetKeyDown(KeyCode.KeypadMinus)) view.ZoomBy(-1f);
            if (Input.GetKeyDown(KeyCode.C)) view.ToggleMode();
            if (Input.GetKeyDown(KeyCode.R)) view.Reset();
            if (Input.GetMouseButtonDown(0)) lastMouse = Input.mousePosition;
            if (Input.GetMouseButton(0))
            {
                view.Orbit(Input.mousePosition - lastMouse);
                lastMouse = Input.mousePosition;
            }
        }

        private void AddShake(float deltaTime)
        {
            if (shake <= 0.001f) return;
            var now = Time.time;
            transform.position += new Vector3(Noise(now, 0f), Noise(now, 7f), Noise(now, 13f)) * shake;
            shake = Mathf.MoveTowards(shake, 0f, deltaTime * 1.6f);
        }

        private static float Noise(float now, float seed) => (Mathf.PerlinNoise(now * 25f, seed) - 0.5f) * 2f;
    }
}
