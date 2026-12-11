using UnityEngine;

namespace RaceLab.Snake.Board
{
    // Particle effects made in code: bursts for meals and deaths, motes drifting over the arena and a
    // starfield below it. All use the additive particle material.
    public static class Effects
    {
        public static void Burst(Transform parent, Material material, Vector3 position, Color color, int count, float speed)
        {
            var system = NewSystem(parent, "Burst", material, position);
            var main = system.main;
            main.loop = false;
            main.duration = 0.2f;
            main.startLifetime = new ParticleSystem.MinMaxCurve(0.5f, 1.1f);
            main.startSpeed = new ParticleSystem.MinMaxCurve(speed * 0.4f, speed);
            main.startSize = new ParticleSystem.MinMaxCurve(0.08f, 0.28f);
            main.startColor = BoardLook.Hdr(color, 0.5f);
            main.gravityModifier = 0.6f;
            main.stopAction = ParticleSystemStopAction.Destroy;
            var emission = system.emission;
            emission.rateOverTime = 0;
            emission.SetBursts(new[] { new ParticleSystem.Burst(0f, (short)count) });
            var shape = system.shape;
            shape.shapeType = ParticleSystemShapeType.Sphere;
            shape.radius = 0.2f;
            FadeOut(system);
            system.Play();
        }

        public static void AddMotes(Transform parent, Material material, float extent)
        {
            var system = NewSystem(parent, "Motes", material, Vector3.up * 1.5f);
            var main = system.main;
            main.startLifetime = 9f;
            main.startSpeed = 0.12f;
            main.startSize = new ParticleSystem.MinMaxCurve(0.03f, 0.09f);
            main.startColor = new ParticleSystem.MinMaxGradient(BoardLook.Hdr(new Color(0.3f, 0.8f, 1f), 1f), BoardLook.Hdr(new Color(0.7f, 0.4f, 1f), 1f));
            main.maxParticles = 300;
            var emission = system.emission;
            emission.rateOverTime = 30f;
            var shape = system.shape;
            shape.shapeType = ParticleSystemShapeType.Box;
            shape.scale = new Vector3(extent * 2.4f, 3f, extent * 2.4f);
            var noise = system.noise;
            noise.enabled = true;
            noise.strength = 0.25f;
            noise.frequency = 0.3f;
            FadeOut(system);
            system.Simulate(9f);
            system.Play();
        }

        // A few huge faint clouds of colour far below the arena.
        public static void AddNebula(Transform parent, Material material)
        {
            var system = NewSystem(parent, "Nebula", material, new Vector3(0, -14f, 10f));
            var main = system.main;
            main.startLifetime = 1000f;
            main.startSpeed = 0f;
            main.startSize = new ParticleSystem.MinMaxCurve(18f, 40f);
            main.startRotation = new ParticleSystem.MinMaxCurve(0f, Mathf.PI * 2f);
            main.startColor = new ParticleSystem.MinMaxGradient(new Color(0.45f, 0.1f, 0.9f, 0.12f), new Color(0.05f, 0.35f, 0.9f, 0.12f));
            main.maxParticles = 40;
            var emission = system.emission;
            emission.rateOverTime = 0;
            emission.SetBursts(new[] { new ParticleSystem.Burst(0f, 40) });
            var shape = system.shape;
            shape.shapeType = ParticleSystemShapeType.Box;
            shape.scale = new Vector3(110f, 6f, 70f);
            system.Play();
        }

        public static void Shockwave(Transform parent, Material material, Vector3 position, Color color)
        {
            var ring = Shapes.Make(PrimitiveType.Cylinder, "Shockwave", parent, material);
            ring.transform.localPosition = new Vector3(position.x, 0.03f, position.z);
            ring.AddComponent<Shockwave>().Begin(color);
        }

        public static void AddStarfield(Transform parent, Material material)
        {
            var system = NewSystem(parent, "Stars", material, new Vector3(0, -6f, 8f));
            var main = system.main;
            main.startLifetime = 1000f;
            main.startSpeed = 0f;
            main.startSize = new ParticleSystem.MinMaxCurve(0.08f, 0.3f);
            main.startColor = new ParticleSystem.MinMaxGradient(new Color(0.6f, 0.7f, 1f), new Color(1f, 0.85f, 1f));
            main.maxParticles = 1200;
            var emission = system.emission;
            emission.rateOverTime = 0;
            emission.SetBursts(new[] { new ParticleSystem.Burst(0f, 1200) });
            var shape = system.shape;
            shape.shapeType = ParticleSystemShapeType.Box;
            shape.scale = new Vector3(140f, 30f, 90f);
            system.Play();
        }

        private static ParticleSystem NewSystem(Transform parent, string name, Material material, Vector3 position)
        {
            var host = new GameObject(name);
            host.transform.SetParent(parent, false);
            host.transform.localPosition = position;
            var system = host.AddComponent<ParticleSystem>();
            system.Stop(true, ParticleSystemStopBehavior.StopEmittingAndClear);
            host.GetComponent<ParticleSystemRenderer>().sharedMaterial = material;
            return system;
        }

        private static void FadeOut(ParticleSystem system)
        {
            var overLifetime = system.colorOverLifetime;
            overLifetime.enabled = true;
            var gradient = new Gradient();
            gradient.SetKeys(
                new[] { new GradientColorKey(Color.white, 0f), new GradientColorKey(Color.white, 1f) },
                new[] { new GradientAlphaKey(0f, 0f), new GradientAlphaKey(1f, 0.15f), new GradientAlphaKey(0f, 1f) });
            overLifetime.color = gradient;
        }
    }
}
