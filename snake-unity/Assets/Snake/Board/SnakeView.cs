using System.Collections.Generic;
using UnityEngine;

namespace RaceLab.Snake.Board
{
    // The snake as one smooth, tapering body with a viper's skin, waving gently as it slides, a viper's head
    // that looks where it goes and gapes at prey ahead, a light that travels with the head, a bulge that runs
    // down the body when it eats and a red flare when it dies.
    public sealed class SnakeView : MonoBehaviour
    {
        private const float HeadRadius = 0.46f;
        private const float NeckRadius = 0.4f;
        private const float TailRadius = 0.12f;
        private const float DeathFlashSeconds = 1.4f;
        private const float HeadModelScale = 1.4f;
        private const int SamplesPerSegment = 6;
        private const float WaveAmplitude = 0.09f;
        private const float GapeDistance = 3.2f;

        private readonly Slither slither = new Slither();
        private readonly MaterialPropertyBlock block = new MaterialPropertyBlock();
        private readonly List<Vector3> joints = new List<Vector3>();
        private readonly List<float> jointRadii = new List<float>();
        private readonly List<Vector3> centres = new List<Vector3>();
        private readonly List<float> radii = new List<float>();
        private SkinTube skin;
        private SnakeHead head;
        private Light headLight;
        private Vector3? prey;
        private float ateAt = -10f;
        private float diedAt = -10f;
        private bool over;
        private Vector3 facing = Vector3.right;

        public Vector3 HeadPosition => slither.Count == 0 ? Vector3.zero : slither.PositionOf(0, Time.time);
        public Vector3 HeadFacing => facing;

        public void Build(BoardLook look)
        {
            var body = new GameObject("Skin", typeof(MeshFilter), typeof(MeshRenderer));
            body.transform.SetParent(transform, false);
            skin = body.AddComponent<SkinTube>();
            skin.Build(look.Skin);
            head = new GameObject("Head").AddComponent<SnakeHead>();
            head.transform.SetParent(transform, false);
            head.Build(look);
            headLight = Shapes.AddPointLight(transform, BoardLook.HeadColor, 4f, 1f);
        }

        public void Follow(IReadOnlyList<Vector2Int> cells, bool isOver)
        {
            over = isOver;
            if (cells.Count > 0) slither.Follow(cells, Time.time);
        }

        // The mouse the head gapes at, or null when there is none.
        public void SetPrey(Vector3? position) => prey = position;

        public void Ate()
        {
            ateAt = Time.time;
            head.Bite();
        }

        public void Died() => diedAt = Time.time;

        private void LateUpdate()
        {
            var count = slither.Count;
            head.gameObject.SetActive(count > 0);
            headLight.enabled = count > 0;
            skin.gameObject.SetActive(count > 0);
            if (count == 0) return;

            var now = Time.time;
            CollectJoints(count, now);
            SmoothBody(now);
            skin.Rebuild(centres, radii);
            TintSkin(now);
            DrawHead(now);
        }

        private void CollectJoints(int count, float now)
        {
            joints.Clear();
            jointRadii.Clear();
            for (var i = 0; i < count; i++)
            {
                var radius = RadiusOf(i, count, now);
                joints.Add(slither.PositionOf(i, now) + Vector3.up * radius);
                jointRadii.Add(radius);
            }
        }

        // A Catmull-Rom curve through the joints, waved sideways a little, ending in a pointed tail.
        private void SmoothBody(float now)
        {
            centres.Clear();
            radii.Clear();
            var last = joints.Count - 1;
            for (var i = 0; i < last; i++)
            for (var s = 0; s < SamplesPerSegment; s++)
            {
                var t = (float)s / SamplesPerSegment;
                AddSample(CatmullRom(i, t), Mathf.Lerp(jointRadii[i], jointRadii[i + 1], t), i + t, now);
            }
            AddSample(joints[last], jointRadii[last], last, now);
            var tailward = last > 0 ? (joints[last] - joints[last - 1]).normalized : -facing;
            AddSample(joints[last] + tailward * 0.45f, 0.02f, last + 0.45f, now);
        }

        private void AddSample(Vector3 centre, float radius, float along, float now)
        {
            var next = centres.Count > 0 ? centre - centres[centres.Count - 1] : facing;
            var side = Vector3.Cross(Vector3.up, next).normalized;
            var calm = Mathf.Clamp01(along / 2f);
            var wave = over ? 0f : Mathf.Sin(along * 2.4f - now * 6f) * WaveAmplitude * calm;
            centres.Add(centre + side * wave);
            radii.Add(radius);
        }

        private Vector3 CatmullRom(int i, float t)
        {
            var p0 = joints[Mathf.Max(i - 1, 0)];
            var p1 = joints[i];
            var p2 = joints[i + 1];
            var p3 = joints[Mathf.Min(i + 2, joints.Count - 1)];
            var t2 = t * t;
            var t3 = t2 * t;
            return 0.5f * (2f * p1 + (p2 - p0) * t + (2f * p0 - 5f * p1 + 4f * p2 - p3) * t2 + (3f * p1 - p0 - 3f * p2 + p3) * t3);
        }

        private void TintSkin(float now)
        {
            var color = Color.white;
            var glow = BoardLook.Hdr(BoardLook.BodyColor, -0.9f + 0.25f * Mathf.Sin(now * 3f) + EatWave(0, now) * 1.5f);
            if (over)
            {
                var flash = Mathf.Clamp01(1f - (now - diedAt) / DeathFlashSeconds) * Mathf.PingPong(now * 8f, 1f);
                color = Color.Lerp(new Color(0.5f, 0.12f, 0.14f), BoardLook.DeathColor, flash);
                glow = BoardLook.Hdr(BoardLook.DeathColor, -1.5f + flash * 1.5f);
            }
            Shapes.Tint(skin.Renderer, block, color, glow);
        }

        private void DrawHead(float now)
        {
            if (slither.Count > 1)
            {
                var ahead = slither.PositionOf(0, now) - slither.PositionOf(1, now);
                if (ahead.sqrMagnitude > 0.0001f) facing = Vector3.Slerp(facing, ahead.normalized, Time.deltaTime * 14f);
            }
            var position = joints[0];
            var headTransform = head.transform;
            headTransform.localPosition = position;
            headTransform.localRotation = Quaternion.LookRotation(facing, Vector3.up);
            headTransform.localScale = Vector3.one * (HeadModelScale * jointRadii[0] / HeadRadius);
            head.Draw(over, GapeAtPrey(position), now);
            headLight.transform.localPosition = position + Vector3.up * 0.9f;
            headLight.color = over ? BoardLook.DeathColor : BoardLook.HeadColor;
            headLight.intensity = over ? 0.8f + Mathf.PingPong(now * 4f, 0.8f) : 1f + EatWave(0, now) * 1.5f;
        }

        // Wide open when the prey is a cell ahead, closed when it is far or behind.
        private float GapeAtPrey(Vector3 headPosition)
        {
            if (prey == null || over) return 0f;
            var toPrey = prey.Value - new Vector3(headPosition.x, 0f, headPosition.z);
            var distance = toPrey.magnitude;
            if (distance < 0.01f || Vector3.Dot(toPrey / distance, facing) < 0.5f) return 0f;
            return Mathf.Clamp01((GapeDistance - distance) / (GapeDistance - 1f));
        }

        private float RadiusOf(int index, int count, float now)
        {
            var along = count <= 1 ? 0f : (float)index / (count - 1);
            var radius = index == 0 ? HeadRadius : Mathf.Lerp(NeckRadius, TailRadius, along * along);
            return radius * (1f + 0.45f * EatWave(index, now));
        }

        // A bulge that runs from the head to the tail in the moment after a meal.
        private float EatWave(int index, float now)
        {
            var front = (now - ateAt) * 10f;
            var distance = index - front;
            return Mathf.Exp(-distance * distance / 2f) * Mathf.Clamp01(1.2f - (now - ateAt) * 0.25f);
        }
    }
}
