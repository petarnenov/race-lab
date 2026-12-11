using System;
using System.Collections.Generic;
using System.Linq;
using UnityEngine;

namespace RaceLab.Maze.Board
{
    public enum GameStatus
    {
        Ready,
        Running,
        Over,
    }

    public enum ChaserMode
    {
        Home,
        Scatter,
        Chase,
        Frightened,
        Eaten,
    }

    // The names of the events a maze frame reports for its tick.
    public static class GameEvents
    {
        public const string Pellet = "pellet";
        public const string Power = "power";
        public const string ChaserEaten = "chaser-eaten";
        public const string LifeLost = "life-lost";
        public const string LevelCleared = "level-cleared";
        public const string GameOver = "game-over";
    }

    // A moving piece: its cell and its heading as a grid step (y growing downward), zero when it has none.
    public sealed class Actor
    {
        public Vector2Int Cell;
        public Vector2Int Heading;
    }

    public sealed class Chaser
    {
        public string Id;
        public Actor Body;
        public ChaserMode Mode;
    }

    public sealed class MazeFrame
    {
        public int Tick;
        public GameStatus Status;
        public int Level;
        public int Lives;
        public int Score;
        public int BestScore;
        public int PauseTicks;
        public int FrightenedTicks;
        public Actor Player;
        public IReadOnlyList<Chaser> Chasers;
        public IReadOnlyList<string> Pellets;
        public IReadOnlyCollection<string> Events;

        public bool Has(string gameEvent) => Events.Contains(gameEvent);
    }

    // The frames of GET /api/maze/events that the board draws, checked strictly: a frame the board
    // cannot place on its maze is refused as a whole.
    public static class Frames
    {
        public const string PelletKinds = ". o";
        public const char Pellet = '.';
        public const char PowerPellet = 'o';

        private const string LayoutKinds = "# =";
        private static readonly string[] ChaserIds = { "ember", "tide", "moss", "dusk" };
        private static readonly Dictionary<string, Vector2Int> Headings = new Dictionary<string, Vector2Int>
        {
            { "up", Vector2Int.down },
            { "down", Vector2Int.up },
            { "left", Vector2Int.left },
            { "right", Vector2Int.right },
        };
        private static readonly Dictionary<string, GameStatus> Statuses = new Dictionary<string, GameStatus>
        {
            { "ready", GameStatus.Ready },
            { "running", GameStatus.Running },
            { "over", GameStatus.Over },
        };
        private static readonly Dictionary<string, ChaserMode> Modes = new Dictionary<string, ChaserMode>
        {
            { "home", ChaserMode.Home },
            { "scatter", ChaserMode.Scatter },
            { "chase", ChaserMode.Chase },
            { "frightened", ChaserMode.Frightened },
            { "eaten", ChaserMode.Eaten },
        };
        private static readonly HashSet<string> KnownEvents = new HashSet<string>
        {
            GameEvents.Pellet, GameEvents.Power, GameEvents.ChaserEaten, GameEvents.LifeLost, GameEvents.LevelCleared, GameEvents.GameOver,
        };

        [Serializable]
        private class LayoutJson
        {
            public int width = -1;
            public int height = -1;
            public int tickMs = -1;
            public string[] walls;
        }

        [Serializable]
        private class ActorJson
        {
            public string id;
            public int x = -1;
            public int y = -1;
            public string direction;
            public string mode;
        }

        [Serializable]
        private class StateJson
        {
            public int tick = -1;
            public string status;
            public int level = -1;
            public int lives = -1;
            public int score = -1;
            public int bestScore = -1;
            public int pauseTicks = -1;
            public int frightenedTicks = -1;
            public ActorJson player;
            public ActorJson[] chasers;
            public string[] pellets;
            public string[] events;
        }

        public static bool TryParseLayout(string json, out MazeLayout layout)
        {
            layout = null;
            var data = Read<LayoutJson>(json);
            if (data == null || data.width <= 0 || data.height <= 0 || data.tickMs <= 0) return false;
            if (!IsGrid(data.walls, data.width, data.height, LayoutKinds)) return false;
            layout = new MazeLayout(data.width, data.height, data.tickMs, data.walls);
            return true;
        }

        public static bool TryParseState(string json, MazeLayout layout, out MazeFrame frame)
        {
            frame = null;
            var data = Read<StateJson>(json);
            if (data == null || !HasCounters(data) || !Statuses.TryGetValue(data.status ?? "", out var status)) return false;
            if (!IsGrid(data.pellets, layout.Width, layout.Height, PelletKinds) || data.events == null) return false;
            if (!TryReadActor(data.player, layout, out var player) || !TryReadChasers(data.chasers, layout, out var chasers)) return false;
            frame = new MazeFrame
            {
                Tick = data.tick,
                Status = status,
                Level = data.level,
                Lives = data.lives,
                Score = data.score,
                BestScore = data.bestScore,
                PauseTicks = data.pauseTicks,
                FrightenedTicks = data.frightenedTicks,
                Player = player,
                Chasers = chasers,
                Pellets = data.pellets,
                Events = new HashSet<string>(data.events.Where(KnownEvents.Contains)),
            };
            return true;
        }

        private static bool HasCounters(StateJson data) =>
            data.tick >= 0 && data.level >= 1 && data.lives >= 0 && data.score >= 0 && data.bestScore >= 0 &&
            data.pauseTicks >= 0 && data.frightenedTicks >= 0;

        private static bool TryReadChasers(ActorJson[] items, MazeLayout layout, out List<Chaser> chasers)
        {
            chasers = null;
            if (items == null) return false;
            var read = new List<Chaser>(items.Length);
            foreach (var item in items)
            {
                if (item == null || Array.IndexOf(ChaserIds, item.id) < 0 || !Modes.TryGetValue(item.mode ?? "", out var mode)) return false;
                if (!TryReadActor(item, layout, out var body)) return false;
                read.Add(new Chaser { Id = item.id, Body = body, Mode = mode });
            }
            chasers = read;
            return true;
        }

        // JsonUtility reads a JSON null string as null or as an empty string; both mean "no direction".
        private static bool TryReadActor(ActorJson item, MazeLayout layout, out Actor actor)
        {
            actor = null;
            if (item == null) return false;
            var cell = new Vector2Int(item.x, item.y);
            if (!layout.Contains(cell)) return false;
            var heading = Vector2Int.zero;
            if (!string.IsNullOrEmpty(item.direction) && !Headings.TryGetValue(item.direction, out heading)) return false;
            actor = new Actor { Cell = cell, Heading = heading };
            return true;
        }

        private static bool IsGrid(string[] rows, int width, int height, string kinds) =>
            rows != null && rows.Length == height && rows.All(row => row != null && row.Length == width && row.All(kinds.Contains));

        private static T Read<T>(string json) where T : class
        {
            if (string.IsNullOrEmpty(json)) return null;
            try
            {
                return JsonUtility.FromJson<T>(json);
            }
            catch (ArgumentException)
            {
                return null;
            }
        }
    }
}
