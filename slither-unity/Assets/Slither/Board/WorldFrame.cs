using System;
using System.Collections.Generic;
using UnityEngine;

namespace RaceLab.Slither.Board
{
    // One snake of a "world" event. Points run from the head to the tail in arena units.
    public sealed class SnakeState
    {
        // The name with who plays the snake: Jev for a player's snake Jev plays, bot for the server's own.
        public string Label => IsBot ? $"{Name} · bot" : DrivenByJev ? $"{Name} · Jev" : Name;

        public string Id;
        public string Name;
        public bool DrivenByJev;
        public bool IsBot;
        public int Hue;
        public int Score;
        public float Width;
        public bool Boost;
        public Vector2[] Points;

        public Vector2 Head => Points[0];
    }

    public struct Food
    {
        public Vector2 Position;
        public int Value;
        public int Hue;
    }

    // A "world" event of GET /api/slither/events: the whole arena after one tick.
    public sealed class WorldFrame
    {
        public int Tick;
        public float TickSeconds;
        public float Radius;
        public IReadOnlyList<SnakeState> Snakes;
        public IReadOnlyList<Food> Food;

        public SnakeState Find(string id)
        {
            if (string.IsNullOrEmpty(id)) return null;
            foreach (var snake in Snakes)
            {
                if (snake.Id == id) return snake;
            }
            return null;
        }

        [Serializable]
        private class SnakeJson
        {
            public string id;
            public string name;
            public string driver;
            public int hue = -1;
            public int score = -1;
            public float width;
            public bool boost;
            public float[] points;
        }

        [Serializable]
        private class WorldJson
        {
            public int tick = -1;
            public int tickMs;
            public float radius;
            public SnakeJson[] snakes;
            public float[] food;
        }

        public static bool TryParse(string json, out WorldFrame frame)
        {
            frame = null;
            WorldJson parsed;
            try
            {
                parsed = JsonUtility.FromJson<WorldJson>(json);
            }
            catch (ArgumentException)
            {
                return false;
            }
            if (parsed == null || parsed.tick < 0 || parsed.tickMs <= 0 || parsed.radius <= 0f) return false;
            if (parsed.snakes == null || parsed.food == null || parsed.food.Length % 4 != 0) return false;
            var snakes = new List<SnakeState>();
            foreach (var snake in parsed.snakes)
            {
                if (!IsValid(snake)) return false;
                snakes.Add(ToState(snake));
            }
            frame = new WorldFrame
            {
                Tick = parsed.tick,
                TickSeconds = parsed.tickMs / 1000f,
                Radius = parsed.radius,
                Snakes = snakes,
                Food = ToFood(parsed.food),
            };
            return true;
        }

        private static bool IsValid(SnakeJson snake) =>
            snake != null && !string.IsNullOrEmpty(snake.id) && snake.name != null && snake.hue >= 0 && snake.score >= 0 &&
            snake.width > 0f && snake.points != null && snake.points.Length >= 2 && snake.points.Length % 2 == 0;

        private static SnakeState ToState(SnakeJson snake)
        {
            var points = new Vector2[snake.points.Length / 2];
            for (var index = 0; index < points.Length; index++)
            {
                points[index] = new Vector2(snake.points[index * 2], snake.points[index * 2 + 1]);
            }
            return new SnakeState
            {
                Id = snake.id,
                Name = snake.name,
                DrivenByJev = snake.driver == "jev",
                IsBot = snake.driver == "bot",
                Hue = snake.hue,
                Score = snake.score,
                Width = snake.width,
                Boost = snake.boost,
                Points = points,
            };
        }

        private static Food[] ToFood(float[] values)
        {
            var food = new Food[values.Length / 4];
            for (var index = 0; index < food.Length; index++)
            {
                food[index] = new Food
                {
                    Position = new Vector2(values[index * 4], values[index * 4 + 1]),
                    Value = Mathf.RoundToInt(values[index * 4 + 2]),
                    Hue = Mathf.RoundToInt(values[index * 4 + 3]),
                };
            }
            return food;
        }
    }
}
