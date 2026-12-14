// Original paper-cut landscape. Paint the static layers once per level.
export function artwork(canvas, level, number, skin) {
  const scene = skin?.scenes[number] ?? skin?.scenes[0];
  const actor = skin ? makeActor(skin) : null;
  const w = 960,
    h = 520;
  const background = document.createElement("canvas");
  background.width = w;
  background.height = h;
  let c = background.getContext("2d");
  let seed = 77 + number;
  const rng = () =>
    (seed = (Math.imul(1664525, seed) + 1013904223) >>> 0) / 4294967296;
  function polygon(color, ...points) {
    c.fillStyle = color;
    c.beginPath();
    for (let i = 0; i < points.length; i += 2)
      c.lineTo(points[i], points[i + 1]);
    c.closePath();
    c.fill();
  }
  function circle(x, y, r, color) {
    c.fillStyle = color;
    c.beginPath();
    c.arc(x, y, r, 0, Math.PI * 2);
    c.fill();
  }
  function box(x, y, w, h, color) {
    c.fillStyle = color;
    c.fillRect(x, y, w, h);
  }
  function glow(x, y, r, color) {
    const g = c.createRadialGradient(x, y, 0, x, y, r);
    g.addColorStop(0, color + "ba");
    g.addColorStop(1, color + "00");
    box(x - r, y - r, r * 2, r * 2, g);
  }
  const sky = c.createLinearGradient(0, 0, 0, h);
  const colors =
    scene?.sky ??
    [
      ["#382753", "#ae5378", "#ffa371"],
      ["#142d54", "#52639b", "#efa2a0"],
      ["#122447", "#226677", "#f2bb74"],
    ][number % 3];
  sky.addColorStop(0, colors[0]);
  sky.addColorStop(0.42, colors[1]);
  sky.addColorStop(0.74, colors[2]);
  sky.addColorStop(1, "#351c42");
  box(0, 0, w, h, sky);
  for (let i = 0; i < 100; i++)
    circle(rng() * w, rng() * 210, 1.2 * rng(), "#ffe5c079");
  const sun = number % 2 ? 690 : 264;
  glow(sun, 164, 198, scene?.sun ?? "#ffbd6f");
  circle(sun, 164, 74, scene?.sun ?? "#ffda99");
  circle(sun, 164, 68, scene ? "#ffffff44" : "#ffe6b1");
  for (let i = 0; i < 18; i++) {
    let x = rng() * w,
      y = 106 + rng() * 225;
    polygon(
      "#ffe6c138",
      x - 90,
      y,
      x + 30,
      y - 3,
      x + 82,
      y + 1,
      x - 20,
      y + 2,
    );
  }
  for (let layer = 0; layer < 3; layer++) {
    const tone = scene
      ? scene.ridges[layer] + ["69", "92", "bd"][layer]
      : ["#70406969", "#492f5c92", "#271e46bd"][layer];
    for (let x = -40; x < w + 140; x += 100) {
      const y = 155 + layer * 90 + rng() * 125;
      polygon(
        tone,
        x - 215,
        h,
        x - 90,
        y + 88,
        x - 34,
        y + 60,
        x,
        y,
        x + 46,
        y + 62,
        x + 92,
        y + 97,
        x + 215,
        h,
      );
    }
  }
  function pine(x, y, r, tone) {
    box(x - r * 0.018, y - r * 0.68, r * 0.036, r * 0.68, tone);
    for (let i = 0; i < 4; i++) {
      const v = y - r + i * r * 0.16,
        b = r * (0.095 + i * 0.034);
      polygon(
        tone,
        x,
        v,
        x - b,
        v + 0.32 * r,
        x,
        v + 0.28 * r,
        x + b,
        v + 0.32 * r,
      );
    }
  }
  for (let i = 0; i < 78; i++)
    pine(
      rng() * w,
      535,
      55 + rng() * 124,
      scene ? scene.trees + "99" : "#16163299",
    );
  for (let side of [0, 1])
    for (let i = 0; i < 6; i++)
      pine(
        side * w + (side ? -1 : 1) * rng() * 100,
        550,
        204 + rng() * 105,
        scene ? scene.trees : "#151631",
      );
  const haze = c.createLinearGradient(0, 370, 0, 520);
  haze.addColorStop(0, "#ff764700");
  haze.addColorStop(1, "#dc567738");
  box(0, 370, w, 150, haze);
  const items = [];
  level.rows.forEach((row, j) =>
    [...row].forEach((s, i) => {
      let x = i * 40,
        y = j * 40;
      if (s === "#" || s === "=") {
        if (s === "#") {
          box(x, y, 40, 40, scene ? scene.stone[0] : "#251c39");
          polygon(
            scene ? scene.stone[1] : "#372747",
            x,
            y + 6,
            x + 38,
            y + 8,
            x + 16,
            y + 37,
            x,
            y + 29,
          );
          polygon(
            scene ? scene.stone[2] : "#453050",
            x + 38,
            y + 11,
            x + 32,
            y + 33,
            x + 18,
            y + 40,
          );
          if (level.rows[j - 1]?.[i] === "#") return;
          for (let a = 0; a < 4; a++) {
            const u = x + 6 + a * 9;
            box(u, y + 9, 2, rng() * 20, "#ab626b70");
          }
        } else {
          box(x, y + 4, 40, 6, "#4d2941");
          box(x + 2, y + 10, 5, 7, "#f59b57");
        }
        box(x, y, 40, 8, scene ? scene.grass[0] : "#ac4a4d");
        box(x, y, 40, 4, scene ? scene.grass[1] : "#ffc77d");
        for (let a = 0; a < 8; a++)
          box(
            x + rng() * 38,
            y - 4 * rng(),
            2,
            5,
            scene ? scene.grass[1] : "#ffac61",
          );
      } else if (s === "!") {
        for (let k = 0; k < 4; k++) {
          const u = x + k * 10;
          polygon("#fc536c", u, y + 40, u + 6, y + 9, u + 10, y + 40);
          polygon("#ffbd9a", u + 2, y + 31, u + 6, y + 9, u + 7, y + 31);
        }
      } else if (s === "E") {
        glow(x + 20, y + 12, 63, "#ff7950");
        for (const u of [x - 1, x + 36]) {
          box(u, y - 19, 6, 59, "#6a263c");
          box(u, y - 19, 3, 59, "#ff8556");
        }
        box(x - 13, y - 10, 66, 5, "#db533e");
        polygon(
          "#281734",
          x - 22,
          y - 33,
          x - 6,
          y - 27,
          x + 48,
          y - 27,
          x + 62,
          y - 33,
          x + 50,
          y - 19,
          x - 9,
          y - 19,
        );
        box(x - 9, y - 20, 59, 4, "#ffb663");
        items.push({ s, x, y, i, j });
      } else if (s === "C" || s === "*") items.push({ s, x, y, i, j });
    }),
  );
  c = canvas.getContext("2d");
  return function render(game, p, t, moving) {
    c.drawImage(background, 0, 0);
    for (const { s, x, y, i, j } of items) {
      if (s === "C") {
        box(x + 5, y - 15, 3, 55, "#3c2845");
        polygon(
          p.checkpoint === j * 24 + i ? "#77f9df" : "#fff9c4",
          x + 8,
          y - 15,
          x + 31,
          y - 9,
          x + 8,
          y + 2,
        );
      } else if (s === "E") {
        const open = p.collected === game.total;
        if (open) glow(x + 20, y + 7, 48, "#fff2ab");
        box(x + 14, y - 5, 12, 17, open ? "#fffac4" : "#902e42");
      } else if (game.hasBell(i, j)) {
        const u = x + 20,
          v = y + 17 + Math.sin(t * 3 + i) * 3;
        glow(u, v, 30, scene ? scene.bell : "#ffae36");
        circle(u, v + 10, 4, "#ffb82d");
        circle(u, v - 9, 3, "#fff8aa");
        circle(u, v, 9, scene ? scene.bell : "#ffce41");
        polygon(
          scene ? scene.bell : "#ffce41",
          u - 9,
          v,
          u + 9,
          v,
          u + 13,
          v + 8,
          u - 13,
          v + 8,
        );
        box(u - 12, v + 6, 24, 3, "#fff6ab");
        circle(u - 3, v - 3, 3, "#fffad8");
      }
    }
    for (let i = 0; i < 22; i++) {
      const a = t * 0.6 + i * 13;
      circle(
        (i * 173 + 32 * Math.cos(a) + w) % w,
        325 + Math.sin(i * 3.7) * 142 + Math.sin(a) * 16,
        1.5 + Math.sin(a) * 0.75,
        "#ffde9288",
      );
    }
    c.save();
    c.translate(p.x * 40, p.y * 40);
    c.scale(p.facing, 1);
    if (p.grounded) {
      c.beginPath();
      c.ellipse(0, -1, 15, 3, 0, 0, 7);
      c.fillStyle = "#26172bb0";
      c.fill();
    }
    if (actor) {
      render.pose = actor(c, p, t, moving);
      c.restore();
      return;
    }
    const stride = moving ? Math.sin(t * 21) * 5 : 0;
    for (const d of [-1, 1]) box(d * (6 + stride) - 3, -7, 7, 7, "#442337");
    c.translate(0, p.grounded ? Math.sin(t * 5) * (moving ? 2 : 1) : -1);
    const tail = Math.sin(t * 9) * 4;
    polygon(
      "#ff8542",
      -5,
      -7,
      -22,
      -7 + tail,
      -29,
      -18 + tail,
      -17,
      -14 + tail,
      -6,
      -16,
    );
    polygon("#fff4d6", -29, -18 + tail, -18, -14 + tail, -22, -7 + tail);
    circle(0, -13, 10, "#f38338");
    polygon(
      "#fff5df",
      -12,
      -20,
      -11,
      -39,
      -2,
      -32,
      6,
      -32,
      13,
      -40,
      14,
      -20,
      6,
      -14,
      -6,
      -14,
    );
    polygon("#f69c6d", -9, -29, -9, -35, -5, -30);
    box(0, -26, 3, 5, "#24203a");
    box(10, -26, 3, 5, "#24203a");
    box(6, -21, 3, 2, "#542942");
    polygon("#ee3445", -10, -16, -32, -21 + tail, -26, -14 + tail, -11, -11);
    box(-11, -17, 22, 5, "#ef3840");
    c.restore();
  };
}

// Decode once per level. The draw loop selects a rectangle without rebuilding pixels.
function makeActor({ sprite, clips }) {
  const { frames, palette, pivot, fps } = sprite;
  const h = frames[0].length,
    w = frames[0][0].length;
  const sheet = document.createElement("canvas");
  sheet.width = w * frames.length;
  sheet.height = h;
  const ctx = sheet.getContext("2d");
  frames.forEach((rows, i) =>
    rows.forEach((row, y) => {
      for (let x = 0; x < w; x++)
        if (row[x] !== ".") {
          ctx.fillStyle = palette[row[x]];
          ctx.fillRect(i * w + x, y, 1, 1);
        }
    }),
  );
  const scale = 40 / Math.max(w, h);
  const width = Math.round(w * scale),
    height = Math.round(h * scale);
  const dx = -Math.round(width * pivot[0]),
    dy = -Math.round(height * pivot[1]);
  const pose = { clip: "", frame: 0 };
  let since = 0;
  return (c, p, t, moving) => {
    const clip = p.grounded
      ? moving
        ? "run"
        : "idle"
      : p.dy < 0
        ? "rise"
        : "fall";
    if (clip !== pose.clip || t < since) since = t;
    const sequence = clips[clip];
    pose.clip = clip;
    pose.frame =
      sequence[Math.floor((t - since) * fps + 1e-8) % sequence.length];
    c.imageSmoothingEnabled = false;
    c.drawImage(sheet, pose.frame * w, 0, w, h, dx, dy, width, height);
    return pose;
  };
}
