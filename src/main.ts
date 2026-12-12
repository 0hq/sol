import "./style.css";
import { installSkydex } from "./skydex";
import { App } from "./app";
import { installConsoleApi } from "./ui/consoleApi";

const app = new App(document.getElementById("canvas") as HTMLCanvasElement);
installConsoleApi(app);
app.start();

installSkydex(app).catch((error) => {
  console.error(error);
  document.getElementById("legend")!.textContent =
    "Unable to load Skydex · reload to retry";
});
