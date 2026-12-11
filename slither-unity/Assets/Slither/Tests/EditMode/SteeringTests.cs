using NUnit.Framework;
using RaceLab.Slither.Board;
using UnityEngine;

namespace RaceLab.Slither.Tests
{
    public sealed class SteeringTests
    {
        [Test]
        public void AngleToMeasuresFromTheXAxisTowardTheYAxis()
        {
            Assert.AreEqual(0f, Steering.AngleTo(Vector2.zero, new Vector2(3f, 0f)), 1e-5f);
            Assert.AreEqual(Mathf.PI / 2f, Steering.AngleTo(new Vector2(1f, 1f), new Vector2(1f, 5f)), 1e-5f);
            Assert.AreEqual(Mathf.PI, Steering.AngleTo(Vector2.zero, new Vector2(-2f, 0f)), 1e-5f);
        }

        [Test]
        public void SendsChangesButNotTooOftenAndAHeartbeatWhenNothingChanges()
        {
            var steering = new Steering();
            Assert.IsTrue(steering.ShouldSend(0f, false, 0f));
            Assert.IsFalse(steering.ShouldSend(1f, false, 0.05f), "too soon");
            Assert.IsTrue(steering.ShouldSend(1f, false, 0.2f), "turned");
            Assert.IsFalse(steering.ShouldSend(1.01f, false, 0.4f), "turned too little");
            Assert.IsTrue(steering.ShouldSend(1.01f, true, 0.5f), "boost changed");
            Assert.IsTrue(steering.ShouldSend(1.01f, true, 1.6f), "heartbeat");
        }

        [Test]
        public void BodyCarriesThePlayerTheAngleAndTheBoost()
        {
            var player = new PlayerSession();
            Assert.IsTrue(player.TryApply("{\"type\":\"slither-player\",\"playerId\":\"p1\",\"token\":\"t1\"}"));
            Assert.AreEqual("{\"playerId\":\"p1\",\"token\":\"t1\",\"angle\":0.5,\"boost\":true}", Steering.Body(player, 0.5f, true));
        }

        [Test]
        public void PlayerSessionTakesOnlyPlayerMessages()
        {
            var player = new PlayerSession();
            Assert.IsFalse(player.HasPlayer);
            Assert.IsFalse(player.TryApply("{\"type\":\"other\",\"playerId\":\"p1\",\"token\":\"t1\"}"));
            Assert.IsFalse(player.TryApply("nope"));
            Assert.IsFalse(player.HasPlayer);
            Assert.IsTrue(player.TryApply("{\"type\":\"slither-player\",\"playerId\":\"\",\"token\":\"\"}"));
            Assert.IsFalse(player.HasPlayer);
        }
    }
}
