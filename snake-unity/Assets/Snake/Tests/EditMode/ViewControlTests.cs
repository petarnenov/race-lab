using NUnit.Framework;
using RaceLab.Snake.Board;
using UnityEngine;

namespace RaceLab.Snake.Tests
{
    public class ViewControlTests
    {
        [Test]
        public void StartsOnTheWholeArena()
        {
            var view = new ViewControl();

            Assert.AreEqual(1f, view.Zoom);
            Assert.AreEqual(0f, view.CloseUp);
            Assert.AreEqual(CameraMode.Overview, view.Mode);
        }

        [Test]
        public void ZoomsInAndOutWithinItsLimits()
        {
            var view = new ViewControl();

            view.ZoomBy(1f);
            Assert.Less(view.Zoom, 1f);
            view.ZoomBy(100f);
            Assert.AreEqual(ViewControl.MinZoom, view.Zoom, 1e-5f);
            Assert.AreEqual(1f, view.CloseUp, 1e-5f);
            view.ZoomBy(-100f);
            Assert.AreEqual(ViewControl.MaxZoom, view.Zoom, 1e-5f);
            Assert.AreEqual(0f, view.CloseUp);
        }

        [Test]
        public void TurnsAroundTheArenaAndKeepsThePitchBetweenItsLimits()
        {
            var view = new ViewControl();

            view.Orbit(new Vector2(100f, 0f));
            Assert.AreEqual(25f, view.Yaw, 1e-4f);
            view.Orbit(new Vector2(0f, -10000f));
            Assert.AreEqual(ViewControl.MaxPitch, view.Pitch);
            view.Orbit(new Vector2(0f, 10000f));
            Assert.AreEqual(ViewControl.MinPitch, view.Pitch);
        }

        [Test]
        public void SwitchesToTheChaseViewAndResetsToTheDefaultView()
        {
            var view = new ViewControl();
            view.ToggleMode();
            view.ZoomBy(3f);
            view.Orbit(new Vector2(40f, 40f));
            Assert.AreEqual(CameraMode.Chase, view.Mode);

            view.Reset();

            Assert.AreEqual(CameraMode.Overview, view.Mode);
            Assert.AreEqual(1f, view.Zoom);
            Assert.AreEqual(0f, view.Yaw);
            Assert.AreEqual(ViewControl.DefaultPitch, view.Pitch);
        }
    }
}
