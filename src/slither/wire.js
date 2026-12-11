// The arena as the "world" event sends it: flat number arrays keep the frame small and readable by
// Unity's JsonUtility. points holds x,y pairs from head to tail; food holds x,y,value,hue quadruples.

function round(value) {
  return Math.round(value * 100) / 100;
}

function toWireSnake(snake, driverOf) {
  return {
    id: snake.id,
    name: snake.name,
    driver: driverOf(snake.id),
    hue: snake.hue,
    score: snake.score,
    width: round(snake.width),
    heading: round(snake.heading),
    boost: snake.boost,
    points: snake.body.flatMap((part) => [round(part.x), round(part.y)]),
  };
}

export function toWorldFrame(snapshot, driverOf) {
  return {
    tick: snapshot.tick,
    tickMs: snapshot.tickMs,
    radius: snapshot.radius,
    snakes: snapshot.snakes.map((snake) => toWireSnake(snake, driverOf)),
    food: snapshot.food.flatMap((item) => [round(item.x), round(item.y), item.value, item.hue]),
  };
}
