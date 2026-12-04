import type {
  ClampContact,
  GripRecord,
  Point,
  Pose,
} from "../../../shared/types";
import {
  CLAMP_FACE,
  CLAMP_PUSH_EPS,
  evaluateClamp,
  pushOutClamp,
  type ClampEvaluation,
} from "../../mechanism/lib/clamp";
import {
  DEG,
  HALF_H,
  HALF_W,
  RAD,
  SLIP_EPS,
  add,
  clampNum,
  forwardLocal,
  midpoint,
  nearestEquivalent,
  normalizeAngle,
  safePose,
  sub,
} from "../lib/geometry";

/** 一次触指接触：local 是按下时捕获的材料点（永不随移动改变），target 是手指当前位置。 */
export interface Contact {
  id: string;
  pointerId?: number | null;
  local: Point;
  target: Point;
  /** 脚本可显式指定左/右指；运行时由材料局部 x 排序得到。 */
  side?: GripRecord["side"];
}

export interface SettleResult {
  pose: Pose;
  demandPose: Pose;
  grips: GripRecord[];
  clamp: ClampContact;
  legal: boolean;
  /** 单指 + 夹具几何联合求解是否生效（夹具真正参与了姿态结算）。 */
  clampGuided: boolean;
  /** 本次结算是否触发了穿透回推。 */
  clampPush: boolean;
}

function rotateVec(v: Point, angleDeg: number): Point {
  const r = angleDeg * DEG;
  const c = Math.cos(r);
  const s = Math.sin(r);
  return { x: c * v.x - s * v.y, y: s * v.x + c * v.y };
}

/**
 * 仅由手指要求求刚体姿态（不含夹具）。
 *
 * 双触时两个材料点之间的距离是玻璃上的固定弦长；手指相对指距哪怕变化，
 * 也只把弦方向对齐到手指 chord、把中点对齐到手指中点——多余/不足的距离
 * 全部表现为各指的滑移，绝不缩放滤片。
 */
export function solveDemandPose(prev: Pose, contacts: Contact[]): Pose {
  if (contacts.length === 0) return safePose(prev);
  if (contacts.length === 1) {
    const c = contacts[0];
    // 单指：被抓材料点严格跟随手指，转角维持上一结算姿态（旋转由第二指/夹具/面板给出）。
    const rotated = rotateVec(c.local, prev.angle);
    return safePose({
      x: c.target.x - rotated.x,
      y: c.target.y - rotated.y,
      angle: prev.angle,
    });
  }
  const [a, b] = [...contacts].sort((p, q) => p.local.x - q.local.x);
  const dLocal = sub(b.local, a.local);
  const dWorld = sub(b.target, a.target);
  let angle = prev.angle;
  if (Math.hypot(dLocal.x, dLocal.y) > 1e-6 && Math.hypot(dWorld.x, dWorld.y) > 1e-6) {
    const chordLocal = Math.atan2(dLocal.y, dLocal.x) * RAD;
    const chordWorld = Math.atan2(dWorld.y, dWorld.x) * RAD;
    const raw = chordWorld - chordLocal;
    // 取与当前角最近的等价角，保证边转边移时不跳变。
    angle = nearestEquivalent(normalizeAngle(raw), prev.angle);
  }
  const mLocal = midpoint(a.local, b.local);
  const mTarget = midpoint(a.target, b.target);
  const mRot = rotateVec(mLocal, angle);
  return safePose({
    x: mTarget.x - mRot.x,
    y: mTarget.y - mRot.y,
    angle,
  });
}

/**
 * 单指持片 + 规定边缘贴钳口时的联合求解。
 *
 * 锚点约束（材料点 = 手指）把片心表示为 θ 的函数；钳口接触是一个标量方程
 * （规定边端点到达钳口线 x=FACE_X）。解出所有 θ 候选，选与当前角最连续、
 * 且整体不穿透、接触点落在钳口线段内的一个。这样夹具边与持指共同决定姿态，
 *  sheet 会沿钳口“转过去”，而不是被硬推离手指。
 */
export function solveSingleGripClamp(
  contact: Contact,
  demand: Pose,
  ev: ClampEvaluation,
): Pose | null {
  if (!ev.engaged && ev.penetration <= CLAMP_PUSH_EPS) return null;
  const T = contact.target;
  const a = contact.local;
  const endpoints: { e: Point }[] = [
    { e: { x: HALF_W, y: -HALF_H } },
    { e: { x: HALF_W, y: HALF_H } },
  ];
  const candidates: number[] = [];
  for (const { e } of endpoints) {
    // x_e(θ) = T.x + (e.x - a.x) cosθ + (a.y - e.y) sinθ
    const A = e.x - a.x;
    const B = a.y - e.y;
    const K = CLAMP_FACE.x - T.x;
    const R = Math.hypot(A, B);
    if (R < 1e-6) continue;
    const ratio = K / R;
    if (ratio < -1.0001 || ratio > 1.0001) continue;
    const phi = Math.atan2(B, A) * RAD;
    const alpha = Math.acos(clampNum(ratio, -1, 1)) * RAD;
    for (const th of [phi - alpha, phi + alpha]) {
      const n = normalizeAngle(th);
      if (n < -62 || n > 62) continue;
      candidates.push(nearestEquivalent(n, demand.angle));
    }
  }
  let best: Pose | null = null;
  let bestDelta = Infinity;
  for (const angle of candidates) {
    const rotated = rotateVec(a, angle);
    const pose = safePose({
      x: T.x - rotated.x,
      y: T.y - rotated.y,
      angle,
    });
    const check = evaluateClamp(pose);
    if (check.penetration > CLAMP_PUSH_EPS + 0.8) continue;
    if (!check.engaged) continue;
    // 用两个端点分别复核：至少有一个端点精确贴线且位于钳口 y 范围内。
    const eTopWorld = forwardLocal({ x: HALF_W, y: -HALF_H }, pose);
    const eBottomWorld = forwardLocal({ x: HALF_W, y: HALF_H }, pose);
    const onJaw = (q: Point) =>
      Math.abs(q.x - CLAMP_FACE.x) <= 1.6 &&
      q.y >= CLAMP_FACE.y0 - 10 &&
      q.y <= CLAMP_FACE.y1 + 10;
    if (!onJaw(eTopWorld) && !onJaw(eBottomWorld)) continue;
    // 接触点必须落在钳口竖段的有效范围内（evaluateClamp 已用容差判断）。
    const delta = Math.abs(angle - demand.angle);
    if (delta < bestDelta) {
      bestDelta = delta;
      best = pose;
    }
  }
  return best;
}

function sideFor(contact: Contact, all: Contact[]): GripRecord["side"] {
  if (contact.side) return contact.side;
  if (all.length === 1) return "held";
  const sorted = [...all].sort((p, q) => p.local.x - q.local.x);
  return sorted[0].id === contact.id ? "left" : "right";
}

/**
 * 一次完整结算：手指需求刚体姿态 → 夹具接触/穿透处理 → 逐指滑移反馈。
 * 纯函数，不修改输入。
 */
export function settle(prev: Pose, contacts: Contact[]): SettleResult {
  const demandPose = solveDemandPose(prev, contacts);
  const ev0 = evaluateClamp(demandPose);

  let pose = demandPose;
  let clampGuided = false;
  let clampPush = false;

  if (contacts.length === 1 && (ev0.engaged || ev0.penetration > CLAMP_PUSH_EPS)) {
    const joint = solveSingleGripClamp(contacts[0], demandPose, ev0);
    if (joint) {
      pose = joint;
      clampGuided = true;
    } else if (ev0.penetration > CLAMP_PUSH_EPS) {
      pose = pushOutClamp(demandPose);
      clampPush = true;
    }
  } else if (ev0.penetration > CLAMP_PUSH_EPS) {
    // 双指要求的姿态穿入夹具：最小校正把片体推到钳口边界，
    // 与手指目标的差值随后体现为滑移（受夹侧）。
    pose = pushOutClamp(demandPose);
    clampPush = true;
  }

  let ev = evaluateClamp(pose);
  if (ev.penetration > CLAMP_PUSH_EPS) {
    pose = pushOutClamp(pose);
    clampPush = true;
    ev = evaluateClamp(pose);
  }

  const grips: GripRecord[] = contacts.map((c) => {
    const world = forwardLocal(c.local, pose);
    const slip = sub(c.target, world);
    const slipMag = Math.hypot(slip.x, slip.y);
    return {
      id: c.id,
      side: sideFor(c, contacts),
      pointerId: c.pointerId ?? null,
      local: { ...c.local },
      target: { ...c.target },
      world,
      slip,
      slipMag,
      state: slipMag <= SLIP_EPS ? "gripped" : "sliding",
    };
  });

  const clampActive = ev.engaged && (clampGuided || clampPush || ev.reason === "clamped");
  let reason: ClampContact["reason"] = ev.reason;
  let note = ev.note;
  if (clampActive && ev.penetration <= CLAMP_PUSH_EPS) {
    reason = "clamped";
    note = clampGuided
      ? "规定边缘受钳口约束：持指与钳口共同结算，片体沿钳口边转边移"
      : "规定边缘实际受夹：夹具挡住穿透，手指超出的行程表现为滑移";
  } else if (ev.reason === "touching") {
    note = "规定边缘接触钳口，尚未形成阻挡";
  }

  const clamp: ClampContact = {
    engaged: ev.engaged,
    constrained: clampActive,
    point: ev.point ? { ...ev.point } : null,
    localPoint: ev.localPoint ? { ...ev.localPoint } : null,
    normal: { ...ev.normal },
    gap: ev.gap,
    penetration: ev.penetration,
    reason,
    note,
  };

  const legal =
    Number.isFinite(pose.x) &&
    Number.isFinite(pose.y) &&
    Number.isFinite(pose.angle) &&
    ev.penetration <= CLAMP_PUSH_EPS + 0.5;

  return { pose, demandPose, grips, clamp, legal, clampGuided, clampPush };
}

/** 真实持片位置：有触指时取各材料点结算世界位置的均值，否则取片心。 */
export function heldFocus(pose: Pose, grips: GripRecord[]): Point {
  if (grips.length === 0) return { x: pose.x, y: pose.y };
  const sum = grips.reduce<Point>((acc, g) => add(acc, g.world), { x: 0, y: 0 });
  return { x: sum.x / grips.length, y: sum.y / grips.length };
}
