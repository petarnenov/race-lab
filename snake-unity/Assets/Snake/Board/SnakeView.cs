using System.Collections.Generic;
using UnityEngine;

namespace RaceLab.Snake.Board
{
    // The snake as a glowing tube: a sphere per segment joined by cylinders, a head with eyes that looks
    // where it goes, a light that travels with the head, a pulse that runs down the body when it eats and a
    // red flare when it dies.
    public sealed class SnakeView : MonoBehaviour
    {
        private const float HeadRadius = 0.46f;
        private const float NeckRadius = 0.4f;
        private const float TailRadius = 0.24f;
        private const float DeathFlashSeconds = 1.4f;

        private readonly Slither slither = new Slither();
        private readonly List<Renderer> joints = new List<Renderer>();
        private readonly List<Renderer> links = new List<Renderer>();
        private readonly MaterialPropertyBlock block = new MaterialPropertyBlock();
        private BoardLook look;
        private Transform head;
        private Light headLight;
        private float ateAt = -10f;
        private float diedAt = -10f;
        private bool over;
        private Vector3 facing = Vector3.right;

        public Vector3 HeadPosition => slither.Count == 0 ? Vector3.zero : slither.PositionOf(0, Time.time);

        public void Build(BoardLook boardLook)
        {
            look = boardLook;
            head = new GameObject("Head").transform;
            head.SetParent(transform, false);
            foreach (var side in new[] { -1f, 1f })
            {
                Shapes.Place(Shapes.Make(PrimitiveType.Sphere, "Eye", head, look.Eye), new Vector3(side * 0.2f, 0.17f, 0.25f), Vector3.one * 0.2f);
                Shapes.Place(Shapes.Make(PrimitiveType.Sphere, "Pupil", head, look.Pupil), new Vector3(side * 0.22f, 0.19f, 0.33f), Vector3.one * 0.09f);
            }
            headLight = Shapes.AddPointLight(transform, BoardLook.HeadColor, 4f, 1.2f);
        }

        public void Follow(IReadOnlyList<Vector2Int> cells, bool isOver)
        {
            over = isOver;
            if (cells.Count > 0) slither.Follow(cells, Time.time);
            EnsureParts(slither.Count);
        }

        public void Ate() => ateAt = Time.time;

        public void Died() => diedAt = Time.time;

        private void LateUpdate()
        {
            var count = slither.Count;
            head.gameObject.SetActive(count > 0);
            headLight.enabled = count > 0;
            if (count == 0) return;

            var now = Time.time;
            for (var i = 0; i < count; i++) DrawJoint(i, count, now);
            for (var i = 0; i < links.Count; i++) DrawLink(i, count, now);
            DrawHead(now);
        }

        private void DrawJoint(int index, int count, float now)
        {
            var radius = RadiusOf(index, count, now);
            var joint = joints[index].transform;
            joint.localPosition = slither.PositionOf(index, now) + Vector3.up * radius;
            joint.localScale = Vector3.one * radius * 2f;
            var color = ColorOf(index, count, now);
            Shapes.Tint(joints[index], block, color, BoardLook.Hdr(color, EmissionOf(index, count, now)));
        }

        private void DrawLink(int index, int count, float now)
        {
            var link = links[index];
            link.enabled = index + 1 < count;
            if (!link.enabled) return;
            var a = joints[index].transform.localPosition;
            var b = joints[index + 1].transform.localPosition;
            var gap = b - a;
            var radius = Mathf.Min(RadiusOf(index, count, now), RadiusOf(index + 1, count, now)) * 0.92f;
            link.enabled = gap.sqrMagnitude > 0.0001f;
            if (!link.enabled) return;
            link.transform.localPosition = (a + b) * 0.5f;
            link.transform.localRotation = Quaternion.FromToRotation(Vector3.up, gap.normalized);
            link.transform.localScale = new Vector3(radius * 2f, gap.magnitude * 0.5f, radius * 2f);
            var color = ColorOf(index, count, now);
            Shapes.Tint(link, block, color, BoardLook.Hdr(color, EmissionOf(index, count, now) - 0.3f));
        }

        private void DrawHead(float now)
        {
            var position = joints[0].transform.localPosition;
            if (slither.Count > 1)
            {
                var ahead = slither.PositionOf(0, now) - slither.PositionOf(1, now);
                if (ahead.sqrMagnitude > 0.0001f) facing = Vector3.Slerp(facing, ahead.normalized, Time.deltaTime * 14f);
            }
            head.localPosition = position;
            head.localRotation = Quaternion.LookRotation(facing, Vector3.up);
            head.localScale = Vector3.one * (RadiusOf(0, slither.Count, now) / HeadRadius);
            headLight.transform.localPosition = position + Vector3.up * 0.9f;
            headLight.color = over ? BoardLook.DeathColor : BoardLook.HeadColor;
            headLight.intensity = over ? 0.8f + Mathf.PingPong(now * 4f, 0.8f) : 1f + EatWave(0, now) * 1.5f;
        }

        private float RadiusOf(int index, int count, float now)
        {
            var along = count <= 1 ? 0f : (float)index / (count - 1);
            var radius = index == 0 ? HeadRadius : Mathf.Lerp(NeckRadius, TailRadius, along);
            return radius * (1f + 0.35f * EatWave(index, now));
        }

        // A bump that runs from the head to the tail in the moment after a meal.
        private float EatWave(int index, float now)
        {
            var front = (now - ateAt) * 22f;
            var distance = index - front;
            return Mathf.Exp(-distance * distance / 6f) * Mathf.Clamp01(1.2f - (now - ateAt) * 0.4f);
        }

        private Color ColorOf(int index, int count, float now)
        {
            var along = count <= 1 ? 0f : (float)index / (count - 1);
            var color = index == 0 ? BoardLook.HeadColor : Color.Lerp(BoardLook.BodyColor, BoardLook.TailColor, along);
            if (!over) return color;
            var flash = Mathf.Clamp01(1f - (now - diedAt) / DeathFlashSeconds);
            var dead = Color.Lerp(new Color(0.35f, 0.08f, 0.1f), BoardLook.DeathColor, flash * Mathf.PingPong(now * 8f, 1f));
            return Color.Lerp(color * 0.3f, dead, 0.85f);
        }

        // Brightest at the head, dimming toward the tail, with a shimmer that runs along the body.
        private float EmissionOf(int index, int count, float now)
        {
            if (over) return 0.6f;
            var along = count <= 1 ? 0f : (float)index / (count - 1);
            var shimmer = 0.3f * Mathf.Sin(now * 5f - index * 0.55f);
            return Mathf.Lerp(0.4f, -0.8f, along) + shimmer + EatWave(index, now) * 1.2f;
        }

        private void EnsureParts(int count)
        {
            while (joints.Count < count) joints.Add(Shapes.Make(PrimitiveType.Sphere, "Segment", transform, look.Snake).GetComponent<Renderer>());
            while (links.Count < count - 1) links.Add(Shapes.Make(PrimitiveType.Cylinder, "Link", transform, look.Snake).GetComponent<Renderer>());
            for (var i = 0; i < joints.Count; i++) joints[i].enabled = i < count;
            for (var i = 0; i < links.Count; i++) links[i].enabled = i < count - 1;
        }
    }
}
