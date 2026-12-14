function frame(tick) {
  const shapes = [{ kind: "disc", x: 320, y: 180, size: 70, color: "#ffcb7e" }];
  for (let i = 1; i <= 5; i++) {
    const phase = ((tick * Math.PI) / 30) * (6 - i) + i;
    shapes.push({
      kind: "disc",
      x: 320 + Math.round((40 + i * 42) * Math.cos(phase)),
      y: 180 + Math.round((28 + i * 24) * Math.sin(phase)),
      size: 10 + 4 * i,
      color: i % 2 ? "#68e2cc" : "#c5a7fb",
    });
  }
  return shapes;
}
