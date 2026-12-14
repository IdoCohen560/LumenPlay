// Keep a recovery action available when a player module fails to load.
const $ = (selector) => document.querySelector(selector);
import("./game.js")
  .then(({ start }) => start())
  .catch((err) => {
    console.error(err);
    $("#view").disabled = $("#mute").disabled = true;
    $("h1").textContent = "Game unavailable";
    $("#intro p").textContent =
      "Check your connection and try again. This game needs WebGL 2 and a secure connection.";
    const retry = $("#begin");
    retry.textContent = "Try again";
    retry.disabled = false;
    retry.onclick = () => {
      retry.disabled = true;
      location.reload();
    };
  });
