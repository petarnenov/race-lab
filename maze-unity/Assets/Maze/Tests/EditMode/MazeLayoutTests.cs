using NUnit.Framework;
using RaceLab.Maze.Board;
using UnityEngine;

namespace RaceLab.Maze.Tests
{
    public class MazeLayoutTests
    {
        private static readonly MazeLayout Layout = new MazeLayout(4, 3, 200, new[]
        {
            "####",
            "  =#",
            "## #",
        });

        [Test]
        public void TellsWallsDoorsAndOpenCellsApart()
        {
            Assert.IsTrue(Layout.IsWall(new Vector2Int(0, 0)));
            Assert.IsTrue(Layout.IsDoor(new Vector2Int(2, 1)));
            Assert.IsFalse(Layout.IsWall(new Vector2Int(2, 1)));
            Assert.IsFalse(Layout.IsWall(new Vector2Int(0, 1)));
        }

        [Test]
        public void CountsCellsOutsideTheGridAsOpen()
        {
            Assert.IsFalse(Layout.Contains(new Vector2Int(-1, 1)));
            Assert.IsFalse(Layout.IsWall(new Vector2Int(-1, 1)));
            Assert.IsFalse(Layout.IsWall(new Vector2Int(4, 0)));
        }

        [Test]
        public void ListsTheCellsOfAKind()
        {
            CollectionAssert.AreEqual(new[] { new Vector2Int(2, 1) }, Layout.CellsOf(MazeLayout.Door));
            Assert.AreEqual(8, System.Linq.Enumerable.Count(Layout.CellsOf(MazeLayout.Wall)));
        }

        [Test]
        public void FindsTheSidesOfAWallThatFaceNoWall()
        {
            CollectionAssert.AreEquivalent(new[] { Vector2Int.down, Vector2Int.up }, Layout.OpenSidesOf(new Vector2Int(1, 0)));
            CollectionAssert.AreEquivalent(new[] { Vector2Int.up, Vector2Int.left, Vector2Int.right }, Layout.OpenSidesOf(new Vector2Int(3, 2)));
            CollectionAssert.AreEquivalent(new[] { Vector2Int.left, Vector2Int.right }, Layout.OpenSidesOf(new Vector2Int(3, 1)));
        }
    }
}
