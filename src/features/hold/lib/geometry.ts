import { FILTER } from "../../../shared/space";
import type { Point, Pose } from "../../../shared/types";

export const DEG = Math.PI / 180;
export const RAD = 180 / Math.PI;
/** 姿态求解允许的宽松工作边界（世界坐标），仅作安全钳制。 */
export const HOLD_BOUNDS = { x: [70, 890] as const, y: [56, 552] as const, angle: [-60, 60] as const };
/** 小于该滑移量（世界像素）视为“咬住”。 */
export const SLIP_EPS = 2.2;

export function clampNum(v: number, min: number, max: number) {
  return Math.max(min, Math.min(max, v));
}
/** 滤片局部坐标 → 世界坐标（与 filter/lib/pose.ts 的 localPoint 互逆）。 */
export function forwardLocal(local: Point, pose: Pose): Point {
  const r = pose.angle * DEG;
  const c = Math.cos(r);
  const s = Math.sin(r);
  return {
    x: pose.x + c * local.x - s * local.y,
    y: pose.y + s * local.x + c * local.y,
  };
}
/** 世界坐标 → 滤片局部坐标。 */
export function inverseWorld(world: Point, pose: Pose): Point {
  const r = pose.angle * DEG;
  const c = Math.cos(r);
  const s = Math.sin(r);
  const dx = world.x - pose.x;
  const dy = world.y - pose.y;
  return { x: c * dx + s * dy, y: -s * dx + c * dy };
}
export function distance(a: Point, b: Point) {
  return Math.hypot(a.x - b.x, a.y - b.y);
}
export function sub(a: Point, b: Point): Point {
  return { x: a.x - b.x, y: a.y - b.y };
}
export function add(a: Point, b: Point): Point {
  return { x: a.x + b.x, y: a.y + b.y };
}
export function scale(a: Point, k: number): Point {
  return { x: a.x * k, y: a.y * k };
}
export function midpoint(a: Point, b: Point): Point {
  return { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 };
}
/** 把角度差归一化到 [-180,180)。 */
export function normalizeAngle(deg: number) {
  let a = ((deg + 180) % 360 + 360) % 360 - 180;
  if (a === -180) a = 180;
  return a;
}
/** 取与参考角最近的等价角（加 360 的整数倍），避免求解时跳变。 */
export function nearestEquivalent(deg: number, reference: number) {
  return deg + 360 * Math.round((reference - deg) / 360);
}

export type EdgeId = "top" | "right" | "bottom" | "left";
export interface SheetEdge {
  id: EdgeId;
  /** 本地端点（按固定顺序）。 */
  localA: Point;
  localB: Point;
  /** 结算姿态下的世界端点。 */
  a: Point;
  b: Point;
}
export const HALF_W = FILTER.width / 2;
export const HALF_H = FILTER.height / 2;
export const PRESCRIBED_EDGE: EdgeId = "right";

/** 滤片四条边（局部），right 即机关夹具规定的受夹边。 */
export function filterEdges(pose: Pose): SheetEdge[] {
  const local: Record<EdgeId, [Point, Point]> = {
    top: [
      { x: -HALF_W, y: -HALF_H },
      { x: HALF_W, y: -HALF_H },
    ],
    right: [
      { x: HALF_W, y: -HALF_H },
      { x: HALF_W, y: HALF_H },
    ],
    bottom: [
      { x: HALF_W, y: HALF_H },
      { x: -HALF_W, y: HALF_H },
    ],
    left: [
      { x: -HALF_W, y: HALF_H },
      { x: -HALF_W, y: -HALF_H },
    ],
  };
  return (Object.keys(local) as EdgeId[]).map((id) => {
    const [localA, localB] = local[id];
    return {
      id,
      localA,
      localB,
      a: forwardLocal(localA, pose),
      b: forwardLocal(localB, pose),
    };
  });
}
export function prescribedEdge(pose: Pose): SheetEdge {
  return filterEdges(pose).find((e) => e.id === PRESCRIBED_EDGE)!;
}

/** 点到线段的最近点与距离。 */
export function closestPointOnSegment(p: Point, a: Point, b: Point): { point: Point; t: number; dist: number } {
  const ab = sub(b, a);
  const len2 = ab.x * ab.x + ab.y * ab.y;
  const t = len2 === 0 ? 0 : clampNum(((p.x - a.x) * ab.x + (p.y - a.y) * ab.y) / len2, 0, 1);
  const point = { x: a.x + ab.x * t, y: a.y + ab.y * t };
  return { point, t, dist: distance(p, point) };
}

/** 两线段最近点对（用于边缘接触检测）。不相交时最近点对必含某条线段的端点。 */
export function segmentClosest(
  a: Point,
  b: Point,
  c: Point,
  d: Point,
): { p1: Point; p2: Point; dist: number; intersects: boolean } {
  const r = sub(b, a);
  const s = sub(d, c);
  const denom = r.x * s.y - r.y * s.x;
  if (Math.abs(denom) > 1e-9) {
    const ca = sub(c, a);
    const t = (ca.x * s.y - ca.y * s.x) / denom;
    const u = (ca.x * r.y - ca.y * r.x) / denom;
    if (t >= -1e-9 && t <= 1 + 1e-9 && u >= -1e-9 && u <= 1 + 1e-9) {
      const p = { x: a.x + r.x * t, y: a.y + r.y * t };
      return { p1: p, p2: p, dist: 0, intersects: true };
    }
  }
  const pairs = [
    (() => {
      const cp = closestPointOnSegment(a, c, d);
      return { p1: a, p2: cp.point, dist: cp.dist, intersects: false };
    })(),
    (() => {
      const cp = closestPointOnSegment(b, c, d);
      return { p1: b, p2: cp.point, dist: cp.dist, intersects: false };
    })(),
    (() => {
      const cp = closestPointOnSegment(c, a, b);
      return { p1: cp.point, p2: c, dist: cp.dist, intersects: false };
    })(),
    (() => {
      const cp = closestPointOnSegment(d, a, b);
      return { p1: cp.point, p2: d, dist: cp.dist, intersects: false };
    })(),
  ];
  return pairs.reduce((best, cur) => (cur.dist < best.dist ? cur : best), pairs[0]);
}

/** 姿态安全钳制（不改变材料点关系，仅兜底）。 */
export function safePose(pose: Pose): Pose {
  return {
    x: clampNum(pose.x, HOLD_BOUNDS.x[0], HOLD_BOUNDS.x[1]),
    y: clampNum(pose.y, HOLD_BOUNDS.y[0], HOLD_BOUNDS.y[1]),
    angle: clampNum(normalizeAngle(pose.angle), HOLD_BOUNDS.angle[0], HOLD_BOUNDS.angle[1]),
  };
}
