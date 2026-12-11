using System.Collections.Generic;
using UnityEngine;

namespace RaceLab.Maze.Board
{
    // The 3D board of the maze game. The game itself runs on the race-lab server: this board draws the
    // frames of GET /api/maze/events and sends the keys to POST /api/maze/direction and POST /api/maze/game.
    // The bridge sends its answers to this object by name.
    public sealed class MazeBoard : MonoBehaviour
    {
        public const string ReceiverName = "MazeBoard";

        private readonly BoardModel model = new BoardModel();
        private readonly Dictionary<string, ChaserView> chasers = new Dictionary<string, ChaserView>();
        private BoardLook look;
        private BoardHud hud;
        private CameraRig cameraRig;
        private MazeLayout layout;
        private MazeGrid grid;
        private GameObject stage;
        private PelletField pellets;
        private PlayerView player;

        private void Start()
        {
            name = ReceiverName;
            look = new BoardLook();
            hud = gameObject.AddComponent<BoardHud>();
            hud.Build(model);
            cameraRig = Camera.main.gameObject.AddComponent<CameraRig>();
            Effects.AddStarfield(transform, look.Particle);
            MazeBridge.Connect(ReceiverName);
        }

        private void Update()
        {
            var direction = Controls.DirectionPressed();
            if (direction != null) MazeBridge.Post(ReceiverName, "/api/maze/direction", Controls.DirectionBody(direction));
            if (Controls.StartPressed() && Controls.CanStart(model.Status)) MazeBridge.Post(ReceiverName, "/api/maze/game", "{}");
            if (Input.GetKeyDown(KeyCode.F)) Screen.fullScreen = !Screen.fullScreen;
        }

        private void LateUpdate()
        {
            if (player != null) cameraRig.Follow(player.Position, player.Facing, Time.deltaTime);
        }

        // Called by the bridge with the JSON of a "maze-layout" event, sent first on every connect.
        public void OnLayout(string json)
        {
            if (!Frames.TryParseLayout(json, out var parsed)) return;
            layout = parsed;
            BuildStage();
        }

        // Called by the bridge with the JSON of a "maze" event.
        public void OnState(string json)
        {
            if (layout == null || !Frames.TryParseState(json, layout, out var frame)) return;
            var now = Time.time;
            model.Apply(frame);
            pellets.Show(frame.Pellets);
            player.Show(frame.Player, now);
            var caught = ShowChasers(frame, now);
            React(frame, caught);
        }

        public void OnConnection(string state)
        {
            if (state == "open") model.MarkConnected();
            else model.MarkDisconnected();
        }

        public void OnPostAnswer(string status)
        {
            var notice = Controls.NoticeFor(int.TryParse(status, out var code) ? code : 0);
            if (notice != null) hud.ShowNotice(notice);
        }

        private void BuildStage()
        {
            if (stage != null) Destroy(stage);
            chasers.Clear();
            stage = new GameObject("Stage");
            stage.transform.SetParent(transform, false);
            grid = new MazeGrid(layout.Width, layout.Height);
            Child<MazeView>("Maze").Build(layout, grid, look);
            pellets = Child<PelletField>("Pellets");
            pellets.Build(layout, grid, look);
            player = Child<PlayerView>("Player");
            player.Build(layout, grid, look);
            Effects.AddMotes(stage.transform, look.Particle, Mathf.Max(grid.Size.x, grid.Size.y) * 0.5f);
            cameraRig.Frame(grid.Size);
        }

        // The chasers this frame caught: those that have just been eaten.
        private List<ChaserView> ShowChasers(MazeFrame frame, float now)
        {
            var caught = new List<ChaserView>();
            foreach (var chaser in frame.Chasers)
            {
                var view = ChaserFor(chaser.Id);
                var wasEaten = view.Mode == ChaserMode.Eaten;
                view.Show(chaser, frame.FrightenedTicks, now);
                if (chaser.Mode == ChaserMode.Eaten && !wasEaten) caught.Add(view);
            }
            return caught;
        }

        private ChaserView ChaserFor(string id)
        {
            if (chasers.TryGetValue(id, out var view)) return view;
            view = Child<ChaserView>(id);
            view.Build(id, layout, grid, look);
            chasers.Add(id, view);
            return view;
        }

        private void React(MazeFrame frame, List<ChaserView> caught)
        {
            var at = player.Position;
            if (frame.Has(GameEvents.Pellet) || frame.Has(GameEvents.Power) || frame.Has(GameEvents.ChaserEaten)) player.Bite();
            if (frame.Has(GameEvents.Pellet)) Effects.Burst(stage.transform, look.Particle, at, BoardLook.PelletColor, 10, 1.6f);
            if (frame.Has(GameEvents.Power))
            {
                Effects.Burst(stage.transform, look.Particle, at, BoardLook.PowerColor, 60, 4f);
                Effects.Shockwave(stage.transform, look.Particle, at, BoardLook.PowerColor);
                cameraRig.Shake(0.1f);
            }
            if (frame.Has(GameEvents.ChaserEaten))
            {
                foreach (var chaser in caught) Effects.Burst(stage.transform, look.Particle, chaser.Position, chaser.Color, 90, 5f);
                cameraRig.Shake(0.15f);
            }
            if (frame.Has(GameEvents.LifeLost))
            {
                Effects.Burst(stage.transform, look.Particle, at, BoardLook.DeathColor, 160, 7f);
                Effects.Shockwave(stage.transform, look.Particle, at, BoardLook.DeathColor);
                cameraRig.Shake(frame.Has(GameEvents.GameOver) ? 0.8f : 0.5f);
            }
            if (frame.Has(GameEvents.LevelCleared))
            {
                Effects.Burst(stage.transform, look.Particle, Vector3.up, BoardLook.PowerColor, 220, 9f);
                Effects.Shockwave(stage.transform, look.Particle, Vector3.zero, BoardLook.PlayerColor);
            }
        }

        private T Child<T>(string childName) where T : Component
        {
            var child = new GameObject(childName);
            child.transform.SetParent(stage.transform, false);
            return child.AddComponent<T>();
        }
    }
}
