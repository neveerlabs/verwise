const SPINNER_FRAMES = ["-", "\\", "|", "/"];

function isPlainMode(stream) {
  return !stream.isTTY || "NO_COLOR" in process.env || Boolean(process.env.CI);
}

export function createProgress(stream = process.stderr) {
  const plain = isPlainMode(stream);
  let timer = null;
  let frame = 0;
  let message = "";
  let active = false;

  const clearLine = () => {
    if (!plain && active) stream.write("\r\x1b[2K");
  };

  const render = () => {
    if (!active || plain) return;
    stream.write(`\r\x1b[2K${SPINNER_FRAMES[frame]} ${message}`);
    frame = (frame + 1) % SPINNER_FRAMES.length;
  };

  return {
    start(nextMessage) {
      this.stop();
      active = true;
      message = nextMessage;
      if (plain) {
        stream.write(`${message}\n`);
      } else {
        render();
        timer = setInterval(render, 120);
        timer.unref?.();
      }
    },
    update(nextMessage) {
      message = nextMessage;
      if (!active) return;
      if (plain) {
        stream.write(`${message}\n`);
      } else {
        render();
      }
    },
    stop(finalMessage) {
      if (timer) clearInterval(timer);
      timer = null;
      if (active) clearLine();
      if (plain && active && finalMessage) stream.write(`${finalMessage}\n`);
      if (!plain && active && finalMessage) stream.write(`\r\x1b[2K${finalMessage}\n`);
      active = false;
      message = "";
    },
    done() {
      this.stop();
    },
  };
}
