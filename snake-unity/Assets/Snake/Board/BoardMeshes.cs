using UnityEngine;

namespace RaceLab.Snake.Board
{
    // The built-in primitive meshes, kept in an asset so the board can draw them without the colliders that
    // GameObject.CreatePrimitive adds; the player is built without the physics module.
    public sealed class BoardMeshes : ScriptableObject
    {
        public const string ResourceName = "BoardMeshes";

        public Mesh sphere;
        public Mesh cube;
        public Mesh cylinder;

        public Mesh For(PrimitiveType type)
        {
            switch (type)
            {
                case PrimitiveType.Sphere: return sphere;
                case PrimitiveType.Cube: return cube;
                case PrimitiveType.Cylinder: return cylinder;
                default: throw new System.ArgumentOutOfRangeException(nameof(type), type, "The board uses spheres, cubes and cylinders");
            }
        }
    }
}
