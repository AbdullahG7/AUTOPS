import { flushSync } from "react-dom";
import { createRoot } from "react-dom/client";

const FONT = "Segoe UI, Arial, sans-serif";

const COLORS = ["--series-1", "--series-2", "--series-3", "--series-4", "--grid", "--text-primary", "--text-secondary", "--drawn-label", "--drawn-box"];

// A figure is for a white page, so it always has the colors of the light theme.
function lightColors() {
  const probe = document.createElement("div");
  probe.dataset.theme = "light";
  document.body.append(probe);
  const style = getComputedStyle(probe);
  const rules = COLORS.map((name) => `${name}:${style.getPropertyValue(name)}`).join(";");
  probe.remove();
  return rules;
}

export function textWidth(text, size) {
  const context = document.createElement("canvas").getContext("2d");
  context.font = `${size}px ${FONT}`;
  return context.measureText(text).width;
}

// Draw a React <svg> element at this size in pixels and save it as a PNG file.
export async function savePng(element, width, height, file) {
  downloadBlob(await pngBlob(element, width, height), file);
}

export function downloadBlob(blob, file) {
  const link = Object.assign(document.createElement("a"), { href: URL.createObjectURL(blob), download: file });
  link.click();
  URL.revokeObjectURL(link.href);
}

// Draw a React <svg> element at this size in pixels, as a PNG blob.
export async function pngBlob(element, width, height) {
  const box  = document.createElement("div");
  const root = createRoot(box);
  flushSync(() => root.render(element));
  const svg   = box.firstElementChild.cloneNode(true);
  root.unmount();

  const style = document.createElementNS("http://www.w3.org/2000/svg", "style");
  style.textContent = `svg{${lightColors()};font-family:${FONT}}`;
  svg.prepend(style);
  svg.setAttribute("width", width);
  svg.setAttribute("height", height);

  const url = URL.createObjectURL(new Blob([new XMLSerializer().serializeToString(svg)], { type: "image/svg+xml" }));
  try {
    const image = new Image();
    image.src = url;
    await image.decode();
    const canvas = Object.assign(document.createElement("canvas"), { width, height });
    canvas.getContext("2d").drawImage(image, 0, 0, width, height);
    const png = await new Promise((resolve) => canvas.toBlob(resolve, "image/png"));
    if (!png) throw new Error("The browser could not make the PNG");
    return png;
  } finally {
    URL.revokeObjectURL(url);
  }
}
