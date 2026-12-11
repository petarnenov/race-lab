using System;
using System.Collections.Generic;
using System.Text.RegularExpressions;
using UnityEngine;

namespace RaceLab.Snake.Board
{
    // The frames of GET /api/events that the board draws, checked as strictly as the 2D page checks them.
    public sealed class SnakeFrame
    {
        public int Tick;
        public GameStatus Status;
        public int Score;
        public int BestScore;
        public IReadOnlyList<Vector2Int> Segments;
    }

    public sealed class MouseFrame
    {
        public int Tick;
        public Vector2Int Mouse;
        public Vector2Int? Poison;
    }

    public enum GameStatus
    {
        Ready,
        Running,
        Over,
    }

    public static class Frames
    {
        public const int GridSize = 20;

        private static readonly Regex NullPoison = new Regex("\"poison\"\\s*:\\s*null");
        private static readonly Regex AnyPoison = new Regex("\"poison\"\\s*:");

        [Serializable]
        private class CellJson
        {
            public int x = -1;
            public int y = -1;
        }

        [Serializable]
        private class SnakeJson
        {
            public int tick = -1;
            public string status;
            public int score = -1;
            public string direction;
            public CellJson[] segments;
            public int bestScore = -1;
        }

        [Serializable]
        private class MouseJson
        {
            public int tick = -1;
            public int x = -1;
            public int y = -1;
            public CellJson poison;
        }

        public static bool TryParseSnake(string json, out SnakeFrame frame)
        {
            frame = null;
            var data = Read<SnakeJson>(json);
            if (data == null || data.tick < 0 || data.score < 0 || data.bestScore < 0 || data.segments == null) return false;
            if (!TryReadStatus(data.status, out var status) || !IsDirection(data.direction)) return false;
            var segments = new List<Vector2Int>(data.segments.Length);
            foreach (var cell in data.segments)
            {
                if (cell == null || !IsCell(cell)) return false;
                segments.Add(new Vector2Int(cell.x, cell.y));
            }
            frame = new SnakeFrame { Tick = data.tick, Status = status, Score = data.score, BestScore = data.bestScore, Segments = segments };
            return true;
        }

        public static bool TryParseMouse(string json, out MouseFrame frame)
        {
            frame = null;
            var data = Read<MouseJson>(json);
            if (data == null || data.tick < 0 || !IsCoordinate(data.x) || !IsCoordinate(data.y) || !AnyPoison.IsMatch(json)) return false;
            Vector2Int? poison = null;
            if (!NullPoison.IsMatch(json))
            {
                if (data.poison == null || !IsCell(data.poison)) return false;
                poison = new Vector2Int(data.poison.x, data.poison.y);
            }
            frame = new MouseFrame { Tick = data.tick, Mouse = new Vector2Int(data.x, data.y), Poison = poison };
            return true;
        }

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

        private static bool TryReadStatus(string text, out GameStatus status)
        {
            status = GameStatus.Ready;
            switch (text)
            {
                case "ready": return true;
                case "running": status = GameStatus.Running; return true;
                case "over": status = GameStatus.Over; return true;
                default: return false;
            }
        }

        private static bool IsDirection(string text) => text == "up" || text == "down" || text == "left" || text == "right";

        private static bool IsCell(CellJson cell) => IsCoordinate(cell.x) && IsCoordinate(cell.y);

        private static bool IsCoordinate(int value) => value >= 0 && value < GridSize;
    }
}
