import type { ClampContact, Point, Pose } from "../../../shared/types";
import {
  DEG,
  RAD,
  clampNum,
  prescribedEdge,
  safePose,
  segmentClosest,
} from "../../hold/lib/geometry";

export interface ClampEvaluation extends ClampContact {
  /** 最深穿透点（规定边上 x 最大的端点）世界坐标与局部坐标。 */
  deep: { world: Point; local: Point } | null;
  /** 规定边缘与钳口线段的最近距离。 */
  distance: number;
  /** 规定边缘的 y 跨度与钳口 y 范围是否重叠。 */
  yOverlap: boolean;
}

/**
 * 边缘机关夹具：安装在观察台右沿的立式钳口。
 *
 * - 钳口规定接触线是竖直线段 FACE（x = FACE_X，y ∈ [Y0, Y1]），钳体位于 x 更大的一侧；
 * - 透明滤片的“规定夹持边缘”是它的右边（局部 x = +FILTER.width/2）；
 * - 只有这条规定边缘与钳口进入接触带时，夹具才约束运动；
 *   未接触时夹具不产生任何约束，也不会放大或缩放滤片。
 */
export const CLAMP_FACE = { x: 826, y0: 168, y1: 472 };
export const CLAMP_TOUCH_EPS = 8;
export const CLAMP_PUSH_EPS = 0.5;
/** 约束法线：由钳体指向滤片自由侧（世界坐标）。 */
export const CLAMP_NORMAL: Point = { x: -1, y: 0 };
/** 姿态校正时旋转自由度的力臂尺度（像素/弧度），用于量纲平衡。 */
const ROT_SCALE = 240;

export function clampFaceSegment(): { a: Point; b: Point } {
  return {
    a: { x: CLAMP_FACE.x, y: CLAMP_FACE.y0 },
    b: { x: CLAMP_FACE.x, y: CLAMP_FACE.y1 },
  };
}

/** 检测规定边缘与钳口的实际接触/穿透状态。 */
export function evaluateClamp(pose: Pose): ClampEvaluation {
  const edge = prescribedEdge(pose);
  const face = clampFaceSegment();
  const closest = segmentClosest(edge.a, edge.b, face.a, face.b);

  // 规定边上 x 最大的点是对竖直钳口的最深凸点（线段上的最大值必在端点）。
  const useA = edge.a.x >= edge.b.x;
  const deepWorld = useA ? edge.a : edge.b;
  const deepLocal = useA ? edge.localA : edge.localB;
  const gap = CLAMP_FACE.x - deepWorld.x;
  const penetration = Math.max(0, -gap);

  const edgeYMin = Math.min(edge.a.y, edge.b.y);
  const edgeYMax = Math.max(edge.a.y, edge.b.y);
  const yOverlap =
    edgeYMax >= CLAMP_FACE.y0 - CLAMP_TOUCH_EPS &&
    edgeYMin <= CLAMP_FACE.y1 + CLAMP_TOUCH_EPS;

  const near = yOverlap && closest.dist <= CLAMP_TOUCH_EPS;
  const engaged = near || penetration > CLAMP_PUSH_EPS;

  let reason: ClampContact["reason"] = "free";
  let note = "规定边缘未接触钳口，夹具不约束运动";
  if (penetration > CLAMP_PUSH_EPS) {
    reason = "clamped";
    note = `规定边缘已穿入钳口 ${penetration.toFixed(1)} 格，夹具约束回推`;
  } else if (engaged) {
    reason = "touching";
    note = "规定边缘刚接触钳口，开始沿钳口滑动";
  }

  const contactPoint = engaged ? closest.p1 : null;
  const contactLocal = contactPoint
    ? inverseLocalApprox(contactPoint, pose)
    : null;

  return {
    engaged,
    constrained: false,
    point: contactPoint,
    localPoint: contactLocal,
    normal: { ...CLAMP_NORMAL },
    gap,
    penetration,
    reason,
    note,
    deep: { world: { ...deepWorld }, local: { ...deepLocal } },
    distance: closest.dist,
    yOverlap,
  };
}

/** 接触点反算滤片局部坐标（仅用于标注）。 */
function inverseLocalApprox(world: Point, pose: Pose): Point {
  const r = pose.angle * DEG;
  const c = Math.cos(r);
  const s = Math.sin(r);
  const dx = world.x - pose.x;
  const dy = world.y - pose.y;
  return { x: c * dx + s * dy, y: -s * dx + c * dy };
}

/**
 * 最小姿态校正把规定边缘的最深点推出钳口（线性化 + 迭代）。
 * 校正量在 (dx,dy,θ) 的加权度量下取最小范数，因此会自然带出少量转动。
 */
export function pushOutClamp(pose: Pose, iterations = 4): Pose {
  let p: Pose = { ...pose };
  for (let i = 0; i < iterations; i += 1) {
    const current = evaluateClamp(p);
    if (!current.deep || current.penetration <= CLAMP_PUSH_EPS) break;
    const q = current.deep.world;
    const n = CLAMP_NORMAL;
    // q 随姿态 (x,y,θ弧度) 的位移雅可比：dq/dθ = (-(q.y-p.y), q.x-p.x)
    const jx = n.x;
    const jy = n.y;
    const jt = n.x * (-(q.y - p.y)) + n.y * (q.x - p.x);
    const need = current.penetration + 0.25;
    const ju2 = jx * jx + jy * jy + (jt / ROT_SCALE) ** 2;
    if (ju2 < 1e-9) break;
    const k = need / ju2;
    const dx = jx * k;
    const dy = jy * k;
    const dThetaRad = ((jt / ROT_SCALE) * k) / ROT_SCALE;
    p = {
      x: p.x + dx,
      y: p.y + dy,
      angle: clampNum(p.angle + dThetaRad * RAD, -90, 90),
    };
  }
  return safePose(p);
}

/** 把结算后的评估结果转成对外的 ClampContact（去掉内部字段）。 */
export function toClampContact(ev: ClampEvaluation, constrained: boolean, note?: string): ClampContact {
  return {
    engaged: ev.engaged,
    constrained,
    point: ev.point ? { ...ev.point } : null,
    localPoint: ev.localPoint ? { ...ev.localPoint } : null,
    normal: { ...ev.normal },
    gap: ev.gap,
    penetration: ev.penetration,
    reason: ev.reason,
    note: note ?? ev.note,
  };
}
