const frames = await (await fetch("./frames.json")).json();
const select = (s) => document.querySelector(s);
const button = select("button"),
  slider = select("input"),
  ctx = select("canvas").getContext("2d");
slider.max = frames.length - 1;
let request = 0,
  last = 0;
function draw(i) {
  ctx.clearRect(0, 0, 640, 360);
  for (const { kind, x, y, color, size } of frames[i]) {
    ctx.fillStyle = color;
    if (kind === "box") ctx.fillRect(x - size / 2, y - size / 2, size, size);
    else {
      ctx.beginPath();
      ctx.arc(x, y, size / 2, 0, Math.PI * 2);
      ctx.fill();
    }
  }
  slider.value = i;
  select("output").value = i + 1 + " / " + frames.length;
}
function pause() {
  cancelAnimationFrame(request);
  request = 0;
  button.textContent = "Play";
}
function play(now) {
  if (now - last >= 1000 / 30) {
    draw((+slider.value + 1) % frames.length);
    last = now;
  }
  request = requestAnimationFrame(play);
}
button.onclick = () => {
  if (request) pause();
  else {
    button.textContent = "Pause";
    request = requestAnimationFrame(play);
  }
};
slider.oninput = () => {
  pause();
  draw(+slider.value);
};
document.addEventListener("visibilitychange", () => {
  if (document.hidden) pause();
});
draw(0);
