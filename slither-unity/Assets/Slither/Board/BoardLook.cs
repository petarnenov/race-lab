using UnityEngine;

namespace RaceLab.Slither.Board
{
    // The materials of the board, written by the editor setup into Resources/SlitherMaterials.
    public sealed class BoardLook
    {
        public readonly Material Floor = Load("Floor");
        public readonly Material Wall = Load("Wall");
        public readonly Material Body = Load("Body");
        public readonly Material Food = Load("Food");
        public readonly Material Eye = Load("Eye");
        public readonly Material Pupil = Load("Pupil");
        public readonly Mesh Sphere = BoardMeshes.Load().sphere;

        private static Material Load(string name)
        {
            var material = Resources.Load<Material>($"SlitherMaterials/{name}");
            if (material == null) throw new MissingReferenceException($"Missing material {name}; run the board setup");
            return material;
        }
    }
}
