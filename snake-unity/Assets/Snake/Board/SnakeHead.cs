using UnityEngine;

namespace RaceLab.Snake.Board
{
    // A viper's head facing +Z, built at the size of the head segment: a wedge skull with angry brow
    // ridges, glowing slit eyes and a forked tongue that flicks out. Skull and jaw hinge at the back of the
    // mouth: the mouth gapes, baring long fangs and a red throat, as prey comes near and snaps shut on it.
    public sealed class SnakeHead : MonoBehaviour
    {
        private const float FlickEverySeconds = 1.7f;
        private const float FlickSeconds = 0.4f;
        private const float JawOpenDegrees = 42f;
        private const float SkullOpenDegrees = 30f;
        private const float BiteSeconds = 0.35f;
        private static readonly Vector3 Hinge = new Vector3(0f, -0.04f, -0.12f);

        private static readonly Color Scales = new Color(0.16f, 0.62f, 0.24f);
        private static readonly Color Belly = new Color(0.55f, 0.75f, 0.35f);
        private static readonly Color Brow = new Color(0.04f, 0.16f, 0.07f);
        private static readonly Color EyeGlow = new Color(1f, 0.78f, 0.1f);
        private static readonly Color Throat = new Color(0.55f, 0.02f, 0.08f);
        private static readonly Color Tongue = new Color(0.9f, 0.08f, 0.2f);
        private static readonly Color Ivory = new Color(0.95f, 0.95f, 0.88f);

        private readonly MaterialPropertyBlock block = new MaterialPropertyBlock();
        private Transform skull;
        private Transform jaw;
        private Transform tongue;
        private Renderer[] skullParts;
        private Renderer[] jawParts;
        private Renderer[] brows;
        private Renderer[] eyes;
        private Renderer[] fangs;
        private Renderer[] throat;
        private Renderer[] tongueParts;
        private float gape;
        private float bitAt = -10f;

        public void Build(BoardLook look)
        {
            skull = Hinged("Skull");
            jaw = Hinged("Jaw");
            skullParts = new[]
            {
                Part(skull, PrimitiveType.Sphere, "Cranium", look.Snake, new Vector3(0f, 0.06f, 0.1f), new Vector3(0.82f, 0.36f, 1.05f)),
                Part(skull, PrimitiveType.Sphere, "Snout", look.Snake, new Vector3(0f, 0.03f, 0.55f), new Vector3(0.52f, 0.24f, 0.6f)),
            };
            brows = new[]
            {
                Part(skull, PrimitiveType.Cube, "Brow", look.Snake, new Vector3(-0.2f, 0.21f, 0.3f), new Vector3(0.17f, 0.07f, 0.42f), new Vector3(0f, 22f, -14f)),
                Part(skull, PrimitiveType.Cube, "Brow", look.Snake, new Vector3(0.2f, 0.21f, 0.3f), new Vector3(0.17f, 0.07f, 0.42f), new Vector3(0f, -22f, 14f)),
            };
            eyes = new[]
            {
                Part(skull, PrimitiveType.Sphere, "Eye", look.Eye, new Vector3(-0.25f, 0.13f, 0.3f), Vector3.one * 0.17f),
                Part(skull, PrimitiveType.Sphere, "Eye", look.Eye, new Vector3(0.25f, 0.13f, 0.3f), Vector3.one * 0.17f),
            };
            Part(skull, PrimitiveType.Sphere, "Slit", look.Pupil, new Vector3(-0.31f, 0.13f, 0.34f), new Vector3(0.03f, 0.15f, 0.06f));
            Part(skull, PrimitiveType.Sphere, "Slit", look.Pupil, new Vector3(0.31f, 0.13f, 0.34f), new Vector3(0.03f, 0.15f, 0.06f));
            Part(skull, PrimitiveType.Sphere, "Nostril", look.Pupil, new Vector3(-0.09f, 0.1f, 0.8f), Vector3.one * 0.05f);
            Part(skull, PrimitiveType.Sphere, "Nostril", look.Pupil, new Vector3(0.09f, 0.1f, 0.8f), Vector3.one * 0.05f);

            jawParts = new[] { Part(jaw, PrimitiveType.Sphere, "LowerJaw", look.Snake, new Vector3(0f, -0.1f, 0.24f), new Vector3(0.66f, 0.16f, 0.95f)) };
            throat = new[]
            {
                Part(skull, PrimitiveType.Sphere, "Palate", look.Snake, new Vector3(0f, -0.04f, 0.28f), new Vector3(0.56f, 0.1f, 0.85f)),
                Part(jaw, PrimitiveType.Sphere, "Throat", look.Snake, new Vector3(0f, -0.03f, 0.2f), new Vector3(0.52f, 0.08f, 0.8f)),
            };
            fangs = new[]
            {
                Fang(skull, look, new Vector3(-0.15f, -0.14f, 0.62f), 0.16f, 14f),
                Fang(skull, look, new Vector3(0.15f, -0.14f, 0.62f), 0.16f, 14f),
                Fang(skull, look, new Vector3(-0.2f, -0.1f, 0.4f), 0.07f, 6f),
                Fang(skull, look, new Vector3(0.2f, -0.1f, 0.4f), 0.07f, 6f),
                Fang(jaw, look, new Vector3(-0.16f, 0.0f, 0.5f), 0.06f, 180f - 8f),
                Fang(jaw, look, new Vector3(0.16f, 0.0f, 0.5f), 0.06f, 180f - 8f),
            };
            BuildTongue(look);
        }

        // gapeTarget is 0 for a closed mouth and 1 for a full gape.
        public void Draw(bool dead, float gapeTarget, float now)
        {
            DrawMouth(dead ? 0.15f : gapeTarget, now);
            var scales = dead ? new Color(0.3f, 0.05f, 0.07f) : Scales;
            TintAll(skullParts, scales, BoardLook.Hdr(scales, dead ? -2f : -1.2f));
            TintAll(jawParts, Belly, BoardLook.Hdr(Belly, -1.2f));
            TintAll(brows, Brow, Color.black);
            var glow = dead ? BoardLook.DeathColor : EyeGlow;
            TintAll(eyes, glow, BoardLook.Hdr(glow, dead ? 0.3f : 0.9f + 0.3f * Mathf.Sin(now * 3f)));
            TintAll(fangs, Ivory, BoardLook.Hdr(Color.white, -1.2f));
            TintAll(throat, Throat, BoardLook.Hdr(Throat, -0.5f));
            TintAll(tongueParts, Tongue, BoardLook.Hdr(Tongue, 0.2f));
            FlickTongue(dead || gape > 0.3f ? 0f : Flick(now), now);
        }

        public void Bite() => bitAt = Time.time;

        // The mouth eases toward the wanted gape; a bite snaps it shut and makes it chomp twice.
        private void DrawMouth(float gapeTarget, float now)
        {
            var sinceBite = now - bitAt;
            if (sinceBite < BiteSeconds) gapeTarget = 0.35f * Mathf.Abs(Mathf.Sin(sinceBite / BiteSeconds * Mathf.PI * 2f));
            var perSecond = gapeTarget < gape ? 8f : 3.5f;
            gape = Mathf.MoveTowards(gape, gapeTarget, Time.deltaTime * perSecond);
            skull.localRotation = Quaternion.Euler(-SkullOpenDegrees * gape, 0f, 0f);
            jaw.localRotation = Quaternion.Euler(JawOpenDegrees * gape, 0f, 0f);
        }

        private Transform Hinged(string name)
        {
            var part = new GameObject(name).transform;
            part.SetParent(transform, false);
            part.localPosition = Hinge;
            return part;
        }

        private Renderer Fang(Transform parent, BoardLook look, Vector3 position, float length, float tilt) =>
            Part(parent, PrimitiveType.Cylinder, "Fang", look.Eye, position, new Vector3(0.04f, length, 0.04f), new Vector3(tilt, 0f, 0f));

        private void BuildTongue(BoardLook look)
        {
            tongue = new GameObject("Tongue").transform;
            tongue.SetParent(transform, false);
            tongue.localPosition = new Vector3(0f, -0.07f, 0.78f);
            tongueParts = new[]
            {
                Part(tongue, PrimitiveType.Cylinder, "TongueBase", look.Snake, new Vector3(0f, 0f, 0.2f), new Vector3(0.035f, 0.2f, 0.035f), new Vector3(90f, 0f, 0f)),
                Part(tongue, PrimitiveType.Cylinder, "TongueFork", look.Snake, new Vector3(-0.04f, 0f, 0.46f), new Vector3(0.025f, 0.08f, 0.025f), new Vector3(90f, -28f, 0f)),
                Part(tongue, PrimitiveType.Cylinder, "TongueFork", look.Snake, new Vector3(0.04f, 0f, 0.46f), new Vector3(0.025f, 0.08f, 0.025f), new Vector3(90f, 28f, 0f)),
            };
        }

        // 0 while the tongue rests inside the mouth, rising to 1 and back during a flick.
        private static float Flick(float now)
        {
            var phase = Mathf.Repeat(now, FlickEverySeconds);
            return phase > FlickSeconds ? 0f : Mathf.Sin(phase / FlickSeconds * Mathf.PI);
        }

        private void FlickTongue(float out01, float now)
        {
            tongue.gameObject.SetActive(out01 > 0.02f);
            tongue.localScale = new Vector3(1f, 1f, out01);
            tongue.localRotation = Quaternion.Euler(8f * Mathf.Sin(now * 40f), 6f * Mathf.Sin(now * 33f), 0f);
        }

        private void TintAll(Renderer[] parts, Color color, Color emission)
        {
            foreach (var part in parts) Shapes.Tint(part, block, color, emission);
        }

        // Positions are given in head space and kept there whatever the parent's hinge offset is.
        private Renderer Part(Transform parent, PrimitiveType type, string name, Material material, Vector3 position, Vector3 scale, Vector3 euler = default)
        {
            var offset = parent == skull || parent == jaw ? Hinge : Vector3.zero;
            var part = Shapes.Place(Shapes.Make(type, name, parent, material), position - offset, scale);
            part.transform.localRotation = Quaternion.Euler(euler);
            return part.GetComponent<Renderer>();
        }
    }
}
