using UnityEngine;

namespace RaceLab.Snake.Board
{
    // The 3D board of the snake game. The game itself runs on the race-lab server: this board draws the
    // frames of GET /api/events and sends the keys to POST /api/direction and POST /api/game, like the
    // 2D page. The bridge sends its answers to this object by name.
    public sealed class SnakeBoard : MonoBehaviour
    {
        public const string ReceiverName = "SnakeBoard";

        private readonly BoardModel model = new BoardModel();
        private BoardLook look;
        private SnakeView snake;
        private MouseView mouse;
        private MouseView poison;
        private BoardHud hud;
        private CameraRig cameraRig;

        private void Start()
        {
            name = ReceiverName;
            look = new BoardLook();
            Child<ArenaView>("Arena").Build(look);
            snake = Child<SnakeView>("Snake");
            snake.Build(look);
            mouse = Child<MouseView>("Mouse");
            mouse.Build(look, look.Mouse, BoardLook.MouseColor, isPoisonous: false);
            poison = Child<MouseView>("Poison");
            poison.Build(look, look.Poison, BoardLook.PoisonColor, isPoisonous: true);
            hud = gameObject.AddComponent<BoardHud>();
            hud.Build(model);
            cameraRig = Camera.main.gameObject.AddComponent<CameraRig>();
            SnakeBridge.Connect(ReceiverName);
        }

        private void Update()
        {
            var direction = Controls.DirectionPressed();
            if (direction != null) SnakeBridge.Post(ReceiverName, "/api/direction", Controls.DirectionBody(direction));
            if (Controls.StartPressed()) SnakeBridge.Post(ReceiverName, "/api/game", "{}");
        }

        private void LateUpdate() => cameraRig.Follow(snake.HeadPosition, snake.HeadFacing, Time.deltaTime);

        // Called by the bridge with the JSON of a "snake" event.
        public void OnSnake(string json)
        {
            if (!Frames.TryParseSnake(json, out var frame)) return;
            var change = model.ApplySnake(frame);
            snake.Follow(frame.Segments, frame.Status == GameStatus.Over);
            React(change);
        }

        // Called by the bridge with the JSON of a "mouse" event.
        public void OnMouse(string json)
        {
            if (!Frames.TryParseMouse(json, out var frame)) return;
            model.ApplyMouse(frame);
            mouse.Show(frame.Mouse);
            snake.SetPrey(BoardGrid.ToWorld(frame.Mouse));
            poison.Show(frame.Poison);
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

        private void React(SnakeChange change)
        {
            var head = snake.HeadPosition + Vector3.up * 0.4f;
            switch (change)
            {
                case SnakeChange.Ate:
                    snake.Ate();
                    Effects.Burst(transform, look.Particle, head, BoardLook.MouseColor, 70, 5f);
                    Effects.Shockwave(transform, look.Particle, head, BoardLook.MouseColor);
                    cameraRig.Shake(0.12f);
                    break;
                case SnakeChange.Died:
                    snake.Died();
                    Effects.Burst(transform, look.Particle, head, BoardLook.DeathColor, 220, 9f);
                    Effects.Shockwave(transform, look.Particle, head, BoardLook.DeathColor);
                    cameraRig.Shake(0.6f);
                    break;
                case SnakeChange.Restarted:
                    Effects.Burst(transform, look.Particle, head, BoardLook.HeadColor, 90, 4f);
                    break;
            }
        }

        private T Child<T>(string childName) where T : Component
        {
            var child = new GameObject(childName);
            child.transform.SetParent(transform, false);
            return child.AddComponent<T>();
        }
    }
}
