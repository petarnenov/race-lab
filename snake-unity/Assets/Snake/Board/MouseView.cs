using UnityEngine;

namespace RaceLab.Snake.Board
{
    // A glowing mouse that bobs on its cell, turns slowly and pops in when it appears. The same model draws
    // the amber mouse and the red poisonous one; the poisonous one throbs and wears a warning ring.
    public sealed class MouseView : MonoBehaviour
    {
        private const float PopSeconds = 0.35f;

        private readonly MaterialPropertyBlock block = new MaterialPropertyBlock();
        private Transform model;
        private Renderer ring;
        private Renderer[] bodyParts;
        private Light glow;
        private Color color;
        private bool poisonous;
        private Vector2Int? cell;
        private float shownAt;

        public void Build(BoardLook look, Material material, Color bodyColor, bool isPoisonous)
        {
            color = bodyColor;
            poisonous = isPoisonous;
            model = new GameObject("Model").transform;
            model.SetParent(transform, false);
            Shapes.Place(Shapes.Make(PrimitiveType.Sphere, "Body", model, material), new Vector3(0, 0.3f, -0.05f), new Vector3(0.5f, 0.42f, 0.66f));
            Shapes.Place(Shapes.Make(PrimitiveType.Sphere, "Snout", model, material), new Vector3(0, 0.33f, 0.3f), new Vector3(0.3f, 0.28f, 0.36f));
            foreach (var side in new[] { -1f, 1f })
            {
                Shapes.Place(Shapes.Make(PrimitiveType.Sphere, "Ear", model, material), new Vector3(side * 0.17f, 0.56f, 0.18f), new Vector3(0.22f, 0.22f, 0.06f));
                Shapes.Place(Shapes.Make(PrimitiveType.Sphere, "Eye", model, look.Pupil), new Vector3(side * 0.09f, 0.42f, 0.42f), Vector3.one * 0.07f);
            }
            var tail = Shapes.Place(Shapes.Make(PrimitiveType.Cylinder, "Tail", model, material), new Vector3(0, 0.22f, -0.55f), new Vector3(0.05f, 0.25f, 0.05f));
            tail.transform.localRotation = Quaternion.Euler(70f, 0, 0);
            bodyParts = System.Array.FindAll(model.GetComponentsInChildren<Renderer>(), part => part.name != "Eye");
            ring = Shapes.Place(Shapes.Make(PrimitiveType.Cylinder, "Ring", transform, look.Glow), new Vector3(0, 0.01f, 0), new Vector3(0.95f, 0.005f, 0.95f)).GetComponent<Renderer>();
            glow = Shapes.AddPointLight(transform, bodyColor, 3.5f, 3f);
            glow.transform.localPosition = Vector3.up * 0.8f;
            Show(null);
        }

        public void Show(Vector2Int? next)
        {
            if (next.Equals(cell)) return;
            if (next.HasValue) shownAt = Time.time;
            cell = next;
            gameObject.SetActive(next.HasValue);
            if (next.HasValue) transform.localPosition = BoardGrid.ToWorld(next.Value);
        }

        private void Update()
        {
            var now = Time.time;
            var pop = Mathf.Clamp01((now - shownAt) / PopSeconds);
            var overshoot = 1f + Mathf.Sin(pop * Mathf.PI) * 0.35f;
            var throb = poisonous ? 1f + 0.08f * Mathf.Sin(now * 9f) : 1f;
            model.localScale = Vector3.one * (pop * overshoot * throb);
            model.localPosition = Vector3.up * (0.08f + 0.08f * Mathf.Sin(now * 3f));
            model.localRotation = Quaternion.Euler(0, now * (poisonous ? -70f : 45f), 0);

            var beat = poisonous ? 1.4f + 0.7f * Mathf.Abs(Mathf.Sin(now * 4.5f)) : 1.1f + 0.25f * Mathf.Sin(now * 2f);
            foreach (var part in bodyParts) Shapes.Tint(part, block, color, BoardLook.Hdr(color, beat - 1.2f));
            var ringScale = poisonous ? 0.95f + 0.15f * Mathf.Sin(now * 6f) : 0.85f + 0.05f * Mathf.Sin(now * 2f);
            ring.transform.localScale = new Vector3(ringScale, 0.005f, ringScale);
            Shapes.Tint(ring, block, color, BoardLook.Hdr(color, beat - 0.5f));
            glow.intensity = beat * 0.8f;
        }
    }
}
