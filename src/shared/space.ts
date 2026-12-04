import type { Point, Viewport } from "./types";
export const WORLD = { width: 960, height: 600 };
export const PLATE = { x: 150, y: 97, width: 660, height: 408 };
export const FILTER = { width: 480, height: 308 };
export function clamp(value: number, min: number, max: number) {
  return Math.max(min, Math.min(value, max));
}
/**
 * 计算视口变换。
 * focus 为世界坐标中的缩放锚点（真实持片位置）：缩放后该点落在画布中心。
 * zoom === 1（或未给 focus）时保持整幅世界居中的原有装框行为。
 */
export function viewport(
  width: number,
  height: number,
  zoom: number,
  focus?: Point,
): Viewport {
  const fit = Math.min(width / WORLD.width, height / WORLD.height);
  const scale = fit * zoom;
  if (zoom <= 1 || !focus) {
    return {
      width,
      height,
      scale,
      x: (width - WORLD.width * scale) / 2,
      y: (height - WORLD.height * scale) / 2,
    };
  }
  return {
    width,
    height,
    scale,
    x: width / 2 - focus.x * scale,
    y: height / 2 - focus.y * scale,
  };
}
export function toWorld(point: Point, view: Viewport): Point {
  return {
    x: (point.x - view.x) / view.scale,
    y: (point.y - view.y) / view.scale,
  };
}
export function inside(
  point: Point,
  rect: { x: number; y: number; width: number; height: number },
) {
  return (
    point.x >= rect.x &&
    point.x <= rect.x + rect.width &&
    point.y >= rect.y &&
    point.y <= rect.y + rect.height
  );
}
