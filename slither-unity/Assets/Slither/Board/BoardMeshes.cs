using UnityEngine;

namespace RaceLab.Slither.Board
{
    // The built-in sphere mesh, kept in an asset: the player is built without the physics module, so it
    // cannot call GameObject.CreatePrimitive.
    public sealed class BoardMeshes : ScriptableObject
    {
        public const string ResourceName = "BoardMeshes";

        public Mesh sphere;

        public static BoardMeshes Load()
        {
            var meshes = Resources.Load<BoardMeshes>(ResourceName);
            if (meshes == null) throw new MissingReferenceException($"Missing Resources/{ResourceName}; run the board setup");
            return meshes;
        }
    }
}
