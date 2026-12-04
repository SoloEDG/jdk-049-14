import type {
  ClampContact,
  HoldCapture,
  HoldSnapshot,
  HoldStep,
  Point,
  Pose,
} from "../../../shared/types";
import {
  CLAMP_PUSH_EPS,
  evaluateClamp,
  toClampContact,
} from "../../mechanism/lib/clamp";
import { inverseWorld } from "../lib/geometry";
import {
  heldFocus,
  settle,
  type Contact,
  type SettleResult,
} from "./engine";

export type ScriptSlot = "L" | "R";
export type HoldEventType = "down" | "move" | "up";
export interface HoldEvent {
  /** 毫秒级时间戳；同刻事件按“先解除抬起的手指，再求其余接触”结算。 */
  t: number;
  type: HoldEventType;
  slot: ScriptSlot;
  at: Point;
}

const MAX_LOG = 80;
const SIDE_OF_SLOT: Record<ScriptSlot, NonNullable<Contact["side"]>> = {
  L: "left",
  R: "right",
};
export const SIDE_LABEL: Record<"left" | "right" | "held" | "none", string> = {
  left: "左指",
  right: "右指",
  held: "持指",
  none: "无触指",
};

function round1(v: number) {
  return Math.round(v * 10) / 10;
}

/**
 * 双触持片会话。React 层持有一个实例（ref），每次指针事件调用对应方法，
 * 引擎纯函数结算后把权威姿态回传 App 持久化，并产出供连续反馈的快照。
 */
export class HoldSession {
  pose: Pose;
  rail = 0;
  contacts: Contact[] = [];
  log: HoldStep[] = [];
  seq = 0;
  rev = 0;
  clock = 0;
  lastNote = "在滤片上按下第一指开始持片；第二指落下即进入双触";

  constructor(pose: Pose) {
    this.pose = { ...pose };
  }

  setRail(rail: number) {
    this.rail = rail;
  }

  /** 控制面板滑块 / 键盘 / 复位 / 切房带来的外部姿态同步。 */
  syncPose(pose: Pose) {
    this.pose = { ...pose };
    this.rev += 1;
  }

  private record(
    kind: HoldStep["kind"],
    title: string,
    note: string,
    order = 0,
    reordered = false,
    t?: number,
  ): HoldStep {
    const result = settle(this.pose, this.contacts);
    this.pose = result.pose;
    this.seq += 1;
    this.rev += 1;
    this.clock += 1;
    const step: HoldStep = {
      seq: this.seq,
      t: t ?? this.clock,
      kind,
      title,
      order,
      reordered,
      pose: { ...result.pose },
      gripCount: result.grips.length,
      slips: result.grips.map((g) => ({ id: g.id, side: g.side, mag: round1(g.slipMag) })),
      clampReason: result.clamp.reason,
      clampPoint: result.clamp.point ? { ...result.clamp.point } : null,
      legal: result.legal,
      note,
    };
    this.log = [...this.log.slice(-(MAX_LOG - 1)), step];
    this.lastNote = note;
    return step;
  }

  private find(id: string) {
    return this.contacts.find((c) => c.id === id) ?? null;
  }

  /** 运行时：指针按下。最多双触；返回 null 表示被忽略（第三指/重复指针）。 */
  pointerDown(pointerId: number, at: Point): HoldStep | null {
    const id = `pointer-${pointerId}`;
    if (this.find(id)) return null;
    if (this.contacts.length >= 2) return null;
    const local = inverseWorld(at, this.pose);
    this.contacts.push({ id, pointerId, local, target: { ...at } });
    this.stampSides();
    return this.record(
      "down",
      `触下指针 ${pointerId}，压住材料点 (${round1(local.x)}, ${round1(local.y)})`,
      `材料点已锁定在片面 (${round1(local.x)}, ${round1(local.y)})；可边转边移`,
    );
  }

  pointerMove(pointerId: number, at: Point): HoldStep | null {
    const c = this.contacts.find((x) => x.pointerId === pointerId);
    if (!c) return null;
    c.target = { ...at };
    const result = settle(this.pose, this.contacts);
    this.pose = result.pose;
    this.seq += 1;
    this.rev += 1;
    this.clock += 1;
    const sliding = result.grips.filter((g) => g.state === "sliding");
    const clampTxt =
      result.clamp.reason === "clamped"
        ? "；夹具实际受夹"
        : result.clamp.reason === "touching"
          ? "；边缘接触钳口"
          : "";
    const slipTxt = sliding.length
      ? `；${sliding.map((g) => `${SIDE_LABEL[g.side]}滑移 ${round1(g.slipMag)}`).join("、")}`
      : "；两指均咬住材料点";
    const step: HoldStep = {
      seq: this.seq,
      t: this.clock,
      kind: "move",
      title: `移动指针 ${pointerId}`,
      order: 0,
      reordered: false,
      pose: { ...result.pose },
      gripCount: result.grips.length,
      slips: result.grips.map((g) => ({ id: g.id, side: g.side, mag: round1(g.slipMag) })),
      clampReason: result.clamp.reason,
      clampPoint: result.clamp.point ? { ...result.clamp.point } : null,
      legal: result.legal,
      note: `连续结算${clampTxt}${slipTxt}`,
    };
    this.log = [...this.log.slice(-(MAX_LOG - 1)), step];
    this.lastNote = step.note;
    return step;
  }

  pointerUp(pointerId: number): HoldStep | null {
    const c = this.contacts.find((x) => x.pointerId === pointerId);
    if (!c) return null;
    const sideLabel = SIDE_LABEL[c.side ?? "held"];
    this.contacts = this.contacts.filter((x) => x.id !== c.id);
    const remaining = this.contacts[0];
    const note = remaining
      ? `${sideLabel}抬起；${SIDE_LABEL[remaining.side ?? "held"]}仍抓住同一材料点 (${round1(remaining.local.x)}, ${round1(remaining.local.y)})，按剩余接触重新结算`
      : `${sideLabel}抬起，持片结束；姿态保留`;
    return this.record("up", `${sideLabel}抬起（指针 ${pointerId}）`, note);
  }

  pointerCancel(pointerId: number): HoldStep | null {
    return this.pointerUp(pointerId);
  }

  /** 脚本：具名 L/R 槽位按下，材料点按当前姿态反算捕获。 */
  scriptDown(slot: ScriptSlot, at: Point, t: number, order: number, reordered: boolean): HoldStep {
    const id = `slot-${slot}`;
    this.contacts = this.contacts.filter((c) => c.id !== id);
    const local = inverseWorld(at, this.pose);
    this.contacts.push({ id, side: SIDE_OF_SLOT[slot], local, target: { ...at } });
    return this.record(
      "down",
      `${SIDE_LABEL[SIDE_OF_SLOT[slot]]}按下 @t=${t}`,
      `${SIDE_LABEL[SIDE_OF_SLOT[slot]]}锁定材料点 (${round1(local.x)}, ${round1(local.y)})`,
      order,
      reordered,
      t,
    );
  }

  scriptMove(slot: ScriptSlot, at: Point, t: number, order: number, reordered: boolean): HoldStep {
    const id = `slot-${slot}`;
    const c = this.contacts.find((x) => x.id === id);
    if (!c) {
      // 移动事件落在未按下的槽位：按“先解除”后的剩余接触规则忽略该指。
      return this.record("move", `${SIDE_LABEL[SIDE_OF_SLOT[slot]]}移动（该指已抬起，忽略）`, "该手指已解除，不参与本次求解", order, reordered, t);
    }
    c.target = { ...at };
    return this.record("move", `${SIDE_LABEL[SIDE_OF_SLOT[slot]]}移动 @t=${t}`, "按当前全部剩余接触连续结算", order, reordered, t);
  }

  scriptUp(slot: ScriptSlot, t: number, order: number, reordered: boolean): HoldStep {
    const id = `slot-${slot}`;
    const label = SIDE_LABEL[SIDE_OF_SLOT[slot]];
    this.contacts = this.contacts.filter((x) => x.id !== id);
    const remaining = this.contacts[0];
    const note = remaining
      ? `${label}已抬起并先解除；${SIDE_LABEL[remaining.side ?? "held"]}继续抓住同一材料点 (${round1(remaining.local.x)}, ${round1(remaining.local.y)})`
      : `${label}已抬起并先解除；无剩余触指`;
    return this.record("up", `${label}抬起 @t=${t}`, note, order, reordered, t);
  }

  /** 双指就位时按材料局部 x 重贴左右标签（只影响标注，不改变材料点）。 */
  private stampSides() {
    if (this.contacts.length === 2) {
      const sorted = [...this.contacts].sort((a, b) => a.local.x - b.local.x);
      sorted[0].side = "left";
      sorted[1].side = "right";
    }
  }

  /**
   * 无触指时的原始夹具评估：直接检查当前权威姿态（可能来自滑块/键盘/复位/
   * 初始姿态），不做投影，这样“非法接触”能真实地挡住采证。
   */
  private rawClampView(): { clamp: ClampContact; legal: boolean } {
    const ev = evaluateClamp(this.pose);
    const legal =
      Number.isFinite(this.pose.x) &&
      Number.isFinite(this.pose.y) &&
      Number.isFinite(this.pose.angle) &&
      ev.penetration <= CLAMP_PUSH_EPS + 0.5;
    return { clamp: toClampContact(ev, ev.engaged), legal };
  }

  /** 派生只读快照（不推进日志/序号）。 */
  snapshot(): HoldSnapshot {
    const log = [...this.log].reverse().slice(0, 14);
    if (this.contacts.length === 0) {
      const { clamp, legal } = this.rawClampView();
      return {
        rev: this.rev,
        active: false,
        gripCount: 0,
        grips: [],
        clamp,
        legal,
        focus: { x: this.pose.x, y: this.pose.y },
        log,
        lastNote: this.lastNote,
      };
    }
    const result: SettleResult = settle(this.pose, this.contacts);
    return {
      rev: this.rev,
      active: true,
      gripCount: result.grips.length,
      grips: result.grips,
      clamp: result.clamp,
      legal: result.legal,
      focus: heldFocus(result.pose, result.grips),
      log,
      lastNote: this.lastNote,
    };
  }

  /** 采证留存的夹持姿态。 */
  capture(rail: number): HoldCapture {
    if (this.contacts.length === 0) {
      const { clamp, legal } = this.rawClampView();
      return {
        rail,
        pose: { ...this.pose },
        legal,
        grips: [],
        clamp,
        capturedAt: Date.now(),
      };
    }
    const result = settle(this.pose, this.contacts);
    return {
      rail,
      pose: { ...result.pose },
      legal: result.legal,
      grips: result.grips.map((g) => ({
        id: g.id,
        side: g.side,
        local: { ...g.local },
        target: { ...g.target },
        world: { ...g.world },
        slipMag: round1(g.slipMag),
        state: g.state,
      })),
      clamp: result.clamp,
      capturedAt: Date.now(),
    };
  }
}

const EVENT_RANK: Record<HoldEventType, number> = { up: 0, down: 1, move: 2 };

/**
 * 按实际发生顺序回放一串快速手势事件。
 * 时间戳相同的重叠事件组：先结算全部 up（解除已经抬起的手指），
 * 再按原顺序结算其余 down/move，最后对剩余接触求姿态。
 * 绝不只检查最终姿态——每一步都留下结算记录。
 */
export function replayEvents(initialPose: Pose, events: HoldEvent[]): {
  session: HoldSession;
  steps: HoldStep[];
} {
  const session = new HoldSession(initialPose);
  const steps: HoldStep[] = [];
  const groups = new Map<number, HoldEvent[]>();
  for (const ev of events) {
    const list = groups.get(ev.t);
    if (list) list.push(ev);
    else groups.set(ev.t, [ev]);
  }
  for (const [t, group] of groups) {
    const authoredOrder = group.map((ev, i) => ({ ev, i }));
    const settledOrder = [...authoredOrder].sort(
      (a, b) => EVENT_RANK[a.ev.type] - EVENT_RANK[b.ev.type] || a.i - b.i,
    );
    const reordered = settledOrder.some((item, idx) => item.i !== idx);
    settledOrder.forEach(({ ev }, order) => {
      let step: HoldStep | null = null;
      if (ev.type === "down") step = session.scriptDown(ev.slot, ev.at, t, order, reordered);
      else if (ev.type === "move") step = session.scriptMove(ev.slot, ev.at, t, order, reordered);
      else step = session.scriptUp(ev.slot, t, order, reordered);
      if (step) steps.push(step);
    });
  }
  return { session, steps };
}

/** 供 UI/校验复用：把快照转成面板所需的简明状态。 */
export function describeSnapshot(s: HoldSnapshot): string {
  if (s.gripCount === 0) return "未触片";
  const parts = s.grips.map((g) => `${SIDE_LABEL[g.side]}·${g.state === "gripped" ? "咬住" : `滑移${round1(g.slipMag)}`}`);
  const clamp = s.clamp.constrained ? "，夹具受夹" : s.clamp.reason === "touching" ? "，边缘接触" : "";
  return `${s.gripCount} 触 ${parts.join(" / ")}${clamp}`;
}
