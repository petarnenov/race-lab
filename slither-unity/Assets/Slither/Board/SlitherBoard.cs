using System.Collections.Generic;
using UnityEngine;

namespace RaceLab.Slither.Board
{
    // The 3D board of the slither arena. The arena runs on the race-lab server: this board draws the frames
    // of GET /api/slither/events and steers the snake of the page's player through POST /api/slither/steer.
    // The bridge sends its answers to this object by name.
    public sealed class SlitherBoard : MonoBehaviour
    {
        public const string ReceiverName = "SlitherBoard";

        private readonly WorldBuffer world = new WorldBuffer();
        private readonly PlayerSession player = new PlayerSession();
        private readonly Steering steering = new Steering();
        private readonly List<Vector2> points = new List<Vector2>();
        private readonly Dictionary<string, SnakeDrawer> drawers = new Dictionary<string, SnakeDrawer>();
        private BoardLook look;
        private FoodDrawer food;
        private ArenaView arena;
        private ArenaHud hud;
        private CameraFollow follow;
        private Camera view;
        private bool connected;
        private SnakeState ownBefore;

        private void Start()
        {
            name = ReceiverName;
            look = new BoardLook();
            food = new FoodDrawer(look);
            hud = gameObject.AddComponent<ArenaHud>();
            hud.Build();
            view = Camera.main;
            follow = view.gameObject.AddComponent<CameraFollow>();
            SlitherBridge.Connect(ReceiverName);
        }

        private void Update()
        {
            if (Input.GetKeyDown(KeyCode.F)) Screen.fullScreen = !Screen.fullScreen;
            var latest = world.Latest;
            if (latest == null) return;
            var progress = world.Progress(Time.time);
            Vector3? ownHead = null;
            hud.ClearNames();
            foreach (var snake in latest.Snakes)
            {
                world.Blend(snake, progress, points);
                Drawer(snake.Id).Draw(snake, points, Time.time);
                var head = ArenaSpace.ToWorld(points[0], snake.Width);
                hud.PlaceName(snake.Id, head);
                if (snake.Id == player.PlayerId) ownHead = head;
            }
            food.Draw(latest.Food, Time.time);
            var own = latest.Find(player.PlayerId);
            if (own != null && ownHead.HasValue && !own.DrivenByJev) Steer(ArenaSpace.ToArena(ownHead.Value));
            follow.Follow(ownHead, own?.Width ?? 0f, latest.Radius, Time.deltaTime);
            hud.Show(latest, own, player.HasPlayer, connected);
        }

        private void Steer(Vector2 head)
        {
            var ray = view.ScreenPointToRay(Input.mousePosition);
            if (!new Plane(Vector3.up, Vector3.zero).Raycast(ray, out var distance)) return;
            var angle = Steering.AngleTo(head, ArenaSpace.ToArena(ray.GetPoint(distance)));
            var boost = Input.GetMouseButton(0) || Input.GetKey(KeyCode.Space);
            if (steering.ShouldSend(angle, boost, Time.time)) SlitherBridge.Steer(ReceiverName, Steering.Body(player, angle, boost));
        }

        private SnakeDrawer Drawer(string id)
        {
            if (!drawers.TryGetValue(id, out var drawer))
            {
                drawer = new SnakeDrawer(look);
                drawers[id] = drawer;
            }
            return drawer;
        }

        // Called by the bridge with the JSON of a "world" event.
        public void OnWorld(string json)
        {
            if (!WorldFrame.TryParse(json, out var frame)) return;
            EnsureArena(frame.Radius);
            world.Push(frame, Time.time);
            var own = frame.Find(player.PlayerId);
            if (ownBefore != null && own == null) hud.ShowBanner($"Game over: {ownBefore.Score} points");
            ownBefore = own;
            ForgetGoneSnakes(frame);
        }

        // Called by the bridge with the player the page plays as.
        public void OnPlayer(string json)
        {
            if (player.TryApply(json)) ownBefore = world.Latest?.Find(player.PlayerId);
        }

        // Called by the bridge when the admin empties the arena; the player's snake did not die.
        public void OnArenaReset(string unused)
        {
            ownBefore = null;
            hud.ShowBanner("The admin reset the arena");
        }

        public void OnConnection(string state) => connected = state == "open";

        // Refused steering is normal while the snake is dead or Jev drives it; nothing to show.
        public void OnSteerAnswer(string status) { }

        private void EnsureArena(float radius)
        {
            if (arena != null && arena.Matches(radius)) return;
            if (arena != null) Destroy(arena.gameObject);
            arena = new GameObject("Arena").AddComponent<ArenaView>();
            arena.transform.SetParent(transform, false);
            arena.Build(look, radius);
        }

        private void ForgetGoneSnakes(WorldFrame frame)
        {
            var gone = new List<string>();
            foreach (var id in drawers.Keys)
            {
                if (frame.Find(id) == null) gone.Add(id);
            }
            foreach (var id in gone) drawers.Remove(id);
        }
    }
}
