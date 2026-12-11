using UnityEngine;

namespace RaceLab.Maze.Board
{
    // The camera over the maze, steered like the one of the snake board. The overview follows the player
    // close up and shows the whole maze when zoomed out; the chase view rides behind the player.
    // Both shake on impact. The wheel or +/- zoom, a mouse drag turns the view, C switches the mode and R
    // resets it.
    public sealed class CameraRig : MonoBehaviour
    {
        private const float Margin = 1.6f;
        private const float Smoothing = 6f;

        private readonly ViewControl view = new ViewControl();
        private Camera lens;
        private Vector2 mazeSize;
        private float zoom = ViewControl.DefaultZoom;
        private float yaw;
        private float pitch = ViewControl.DefaultPitch;
        private Vector3 focus = Vector3.zero;
        private float shake;
        private Vector3 lastMouse;

        public void Frame(Vector2 size)
        {
            lens = GetComponent<Camera>();
            mazeSize = size;
        }

        public void Shake(float strength) => shake = Mathf.Max(shake, strength);

        public void Follow(Vector3 player, Vector3 facing, float deltaTime)
        {
            if (lens == null) return;
            ReadInput();
            var ease = 1f - Mathf.Exp(-Smoothing * deltaTime);
            zoom = Mathf.Lerp(zoom, view.Zoom, ease);
            yaw = Mathf.LerpAngle(yaw, view.Yaw, ease);
            pitch = Mathf.Lerp(pitch, view.Pitch, ease);

            if (view.Mode == CameraMode.Chase) Chase(player, facing, ease);
            else Overview(player, ease);
            AddShake(deltaTime);
        }

        private void Overview(Vector3 player, float ease)
        {
            var now = Time.time;
            focus = Vector3.Lerp(focus, Vector3.Lerp(Vector3.zero, player, view.CloseUp), ease);
            var turn = Quaternion.Euler(pitch + Mathf.Sin(now * 0.21f) * 1.2f, yaw + Mathf.Sin(now * 0.13f) * 2f, 0f);
            transform.position = focus + turn * Vector3.back * (FittingDistance() * zoom);
            transform.LookAt(focus);
        }

        private void Chase(Vector3 player, Vector3 facing, float ease)
        {
            var behind = Quaternion.Euler(0f, yaw, 0f) * facing;
            var height = Mathf.Lerp(2.5f, 9f, Mathf.InverseLerp(ViewControl.MinPitch, ViewControl.MaxPitch, pitch));
            var target = player - behind * (5.5f * zoom) + Vector3.up * (height * zoom);
            transform.position = Vector3.Lerp(transform.position, target, ease);
            focus = Vector3.Lerp(focus, player + facing * 4f, ease);
            transform.LookAt(focus);
        }

        private float FittingDistance()
        {
            var halfHeight = Mathf.Tan(lens.fieldOfView * 0.5f * Mathf.Deg2Rad);
            var halfWidth = halfHeight * lens.aspect;
            return Mathf.Max((mazeSize.y * 0.5f + Margin) / halfHeight, (mazeSize.x * 0.5f + Margin) / halfWidth);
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
