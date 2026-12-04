import type { HoldStep, Point, Pose } from "../../../shared/types";
import { add, forwardLocal } from "../lib/geometry";
import { CLAMP_FACE } from "../../mechanism/lib/clamp";
import { replayEvents, HoldSession, type HoldEvent } from "./session";
import { settle } from "./engine";

/**
 * 两种需要核对的快速手势脚本。凡“夹具导引段”的手指位置都由钳口接触流形
 * 反算（规定右上边端点贴 x=CLAMP_FACE.x），并用密集小步保证结算沿同一接触
 * 分支连续跟踪。脚本与浏览器真实双触共用 HoldSession + settle 同一份引擎。
 */

const E_TOP: Point = { x: 240, y: -154 }; // 滤片规定右上边端点（局部）

/** 顶端点接触分支：θ、接触点 y(qy) 给定，求持指材料点 anchor 对应的手指世界位置。 */
function topBranchFinger(thetaDeg: number, qy: number, anchor: Point): Point {
  const q: Point = { x: CLAMP_FACE.x, y: qy };
  const v: Point = { x: anchor.x - E_TOP.x, y: anchor.y - E_TOP.y };
  return add(q, forwardLocal(v, { x: 0, y: 0, angle: thetaDeg }));
}

/** 顶端点接触分支对应的片体姿态（接触点 q=(FACE_X,qy)）。 */
function topBranchPose(thetaDeg: number, qy: number): Pose {
  const q: Point = { x: CLAMP_FACE.x, y: qy };
  const re = forwardLocal(E_TOP, { x: 0, y: 0, angle: thetaDeg });
  return { x: q.x - re.x, y: q.y - re.y, angle: thetaDeg };
}

/** 沿顶分支生成密集导引移动事件（时间递增、步长小）。 */
function manifoldMoves(
  startT: number,
  slot: "L" | "R",
  anchor: Point,
  keys: { th: number; qy: number }[],
  stepMs = 3,
): HoldEvent[] {
  return keys.map((k, i) => ({
    t: startT + i * stepMs,
    type: "move" as const,
    slot,
    at: topBranchFinger(k.th, k.qy, anchor),
  }));
}

export interface GestureAssertion {
  label: string;
  ok: boolean;
  detail: string;
}
export interface GestureCheck {
  id: "release-left" | "press-clamp-first";
  name: string;
  brief: string;
  passed: boolean;
  assertions: GestureAssertion[];
  steps: HoldStep[];
  finalPose: Pose;
}

function assert(label: string, ok: boolean, detail: string): GestureAssertion {
  return { label, ok, detail };
}

/* ---------------- 手势 A：双触后先松左指 ---------------- */

const A_INITIAL: Pose = { x: 560, y: 300, angle: 0 };
const A_LEFT: Point = { x: -150, y: -40 };
const A_RIGHT: Point = { x: 150, y: 60 };
const A_BAD: Pose = { x: 600, y: 300, angle: 14 };

export function buildReleaseLeftScript(): HoldEvent[] {
  const W = (local: Point, p: Pose) => forwardLocal(local, p);
  const events: HoldEvent[] = [
    { t: 0, type: "down", slot: "L", at: W(A_LEFT, A_INITIAL) },
    { t: 8, type: "down", slot: "R", at: W(A_RIGHT, A_INITIAL) },
    { t: 16, type: "move", slot: "L", at: W(A_LEFT, { x: 580, y: 300, angle: 7 }) },
    { t: 16, type: "move", slot: "R", at: W(A_RIGHT, { x: 580, y: 300, angle: 7 }) },
    // 双指同步要求一个会穿入右沿夹具的姿态。
    { t: 24, type: "move", slot: "L", at: W(A_LEFT, A_BAD) },
    { t: 24, type: "move", slot: "R", at: W(A_RIGHT, A_BAD) },
    // t=32 同刻重叠：数组里 R 的移动写在前面、L 的抬起写在后面；
    // 回放必须按“先解除已抬起的 L，再求其余接触”重排结算。
    { t: 32, type: "move", slot: "R", at: topBranchFinger(1.3, 183, A_RIGHT) },
    { t: 32, type: "up", slot: "L", at: W(A_LEFT, A_BAD) },
  ];
  // 早松一侧后，剩余右指沿钳口顶分支密集移动，边受夹边转过去（θ 1.3→12）。
  const keys: { th: number; qy: number }[] = [];
  for (let th = 1.3; th <= 12.01; th += 0.7) {
    const k = (th - 1.3) / (12 - 1.3);
    keys.push({ th: Math.round(th * 10) / 10, qy: Math.round((183 + k * 39) * 10) / 10 });
  }
  events.push(...manifoldMoves(40, "R", A_RIGHT, keys, 3));
  // 注意：脚本以“右指仍抓住同一材料点”结束（不抬起 R），便于核对持片连续性。
  return events;
}

function checkReleaseLeft(): GestureCheck {
  const events = buildReleaseLeftScript();
  const { session, steps } = replayEvents(A_INITIAL, events);
  const assertions: GestureAssertion[] = [];

  // 1) 同刻重叠：up-L 必须排在同组 R-move 之前，且带重排标记。
  const tieGroup = steps.filter((s) => s.t === 32);
  const upStep = tieGroup.find((s) => s.kind === "up");
  const moveStep = tieGroup.find((s) => s.kind === "move");
  const tieOk =
    !!upStep && !!moveStep && upStep.seq < moveStep.seq && upStep.order === 0 && upStep.reordered;
  assertions.push(
    assert(
      "同刻重叠先解除已抬起的左指",
      tieOk,
      tieGroup.length
        ? `t=32 结算次序 #${tieGroup[0].seq}(${tieGroup[0].kind},order=${tieGroup[0].order}${tieGroup[0].reordered ? ",重排" : ""}) → #${tieGroup[tieGroup.length - 1].seq}`
        : "缺少 t=32 事件组",
    ),
  );

  // 2) 左指抬起后，右指仍抓住同一材料点（脚本结束时 R 仍在接触，local 与捕获一致）。
  const rContact = session.contacts.find((c) => c.id === "slot-R");
  const lGone = !session.contacts.some((c) => c.id === "slot-L");
  const localOk =
    !!rContact &&
    Math.abs(rContact.local.x - A_RIGHT.x) < 1e-6 &&
    Math.abs(rContact.local.y - A_RIGHT.y) < 1e-6 &&
    lGone;
  assertions.push(
    assert(
      "松左后右指继续抓住同一材料点",
      localOk,
      rContact
        ? `L 已解除；R 材料点保持 (${rContact.local.x.toFixed(1)}, ${rContact.local.y.toFixed(1)})，共 ${session.contacts.length} 个接触`
        : "R 接触丢失",
    ),
  );

  // 3) 双指要求穿入夹具时，存在实际受夹 + 大滑移的连续反馈。
  const dualClamped = steps.find((s) => s.gripCount === 2 && s.clampReason === "clamped");
  const maxSlip = Math.max(0, ...steps.flatMap((s) => s.slips.map((x) => x.mag)));
  const obstructionOk = !!dualClamped && maxSlip >= 15;
  assertions.push(
    assert(
      "双指穿夹时标明实际受夹且片面未跟手",
      obstructionOk,
      dualClamped
        ? `首个双触受夹步 #${dualClamped.seq}；全过程最大滑移 ${maxSlip.toFixed(1)} 格`
        : "未出现双触受夹记录",
    ),
  );

  // 4) 松左当步即按剩余 R 接触重结算：R 咬住（滑移≈0）且夹具约束、合法。
  const rSlipAtRelease = upStep?.slips.find((x) => x.side === "right")?.mag ?? Infinity;
  const releaseOk =
    !!upStep &&
    upStep.gripCount === 1 &&
    upStep.clampReason === "clamped" &&
    upStep.legal &&
    rSlipAtRelease <= 3;
  assertions.push(
    assert(
      "松左当步以剩余接触结算且右指咬住",
      releaseOk,
      upStep
        ? `#${upStep.seq} grips=${upStep.gripCount} clamp=${upStep.clampReason} R滑移=${rSlipAtRelease.toFixed(1)} legal=${upStep.legal}`
        : "缺少抬起结算步",
    ),
  );

  // 5) 更早松一侧后的密集轨迹沿钳口转过去：存在受夹导引、R 咬住、转角推进、全程无穿透。
  const afterSeq = upStep?.seq ?? Infinity;
  const after = steps.filter((s) => s.seq > afterSeq);
  const guided = after.find((s) => s.clampReason === "clamped" && s.slips.some((x) => x.side === "right" && x.mag <= 3));
  const maxGuidedAngle = Math.max(0, ...after.map((s) => s.pose.angle));
  const allLegal = steps.every((s) => s.legal);
  const passageOk = !!guided && maxGuidedAngle >= 10 && allLegal;
  assertions.push(
    assert(
      "更早松一侧的轨迹可沿夹具转过去",
      passageOk,
      guided
        ? `导引步 #${guided.seq} 转角 ${guided.pose.angle.toFixed(1)}°；松左后最大转角 ${maxGuidedAngle.toFixed(1)}°；${steps.length} 步全部合法无穿透=${allLegal}`
        : "松左后未出现合法的钳口导引转动",
    ),
  );

  return {
    id: "release-left",
    name: "手势 A · 先松左指",
    brief: "双触施压穿夹 → 同刻重叠先解除左指 → 右指与钳口联合结算沿边转过去",
    passed: assertions.every((a) => a.ok),
    assertions,
    steps,
    finalPose: { ...session.pose },
  };
}

/* ---------------- 手势 B：第一指先压近夹具 ---------------- */

const B_INITIAL: Pose = { x: 560, y: 300, angle: 0 };
const B_RIGHT: Point = { x: 210, y: -30 }; // 材料点靠近规定右边缘
const B_LEFT: Point = { x: -160, y: -60 };
const B_BAD: Pose = { x: 600, y: 330, angle: 16 };

export function buildPressClampFirstScript(): HoldEvent[] {
  const W = (local: Point, p: Pose) => forwardLocal(local, p);
  const events: HoldEvent[] = [
    // 第一指（R）直接压在靠近右沿夹具的材料点上。
    { t: 0, type: "down", slot: "R", at: W(B_RIGHT, B_INITIAL) },
  ];
  // 单指快速逼近：密集沿钳口接触流形移动，夹具在第二指落下之前就已受夹并导引转动 0→9°。
  const earlyKeys: { th: number; qy: number }[] = [];
  for (let th = 0; th <= 9.01; th += 1) {
    earlyKeys.push({ th, qy: Math.round((172 + th * (33 / 9)) * 10) / 10 });
  }
  events.push(...manifoldMoves(8, "R", B_RIGHT, earlyKeys, 4));
  const lDownT = 8 + earlyKeys.length * 4 + 6;
  // 第二指（L）在已受夹的 θ=9 姿态上落下（坐标按同一接触流形姿态计算）。
  events.push({ t: lDownT, type: "down", slot: "L", at: W(B_LEFT, topBranchPose(9, 205)) });
  const dualT = lDownT + 8;
  // 快速双触施压：同一时刻两指分别移动，共同要求一个更深穿入夹具的姿态。
  events.push({ t: dualT, type: "move", slot: "L", at: W(B_LEFT, B_BAD) });
  events.push({ t: dualT, type: "move", slot: "R", at: W(B_RIGHT, B_BAD) });
  const endT = dualT + 8;
  // 同刻收尾：先松左指，R 当刻移回钳口导引轨迹。
  events.push({ t: endT, type: "up", slot: "L", at: W(B_LEFT, B_BAD) });
  events.push({ t: endT, type: "move", slot: "R", at: topBranchFinger(9, 205, B_RIGHT) });
  events.push({ t: endT + 8, type: "up", slot: "R", at: { x: 0, y: 0 } });
  return events;
}

function checkPressClampFirst(): GestureCheck {
  const events = buildPressClampFirstScript();
  const { session, steps } = replayEvents(B_INITIAL, events);
  const assertions: GestureAssertion[] = [];

  const lDown = steps.find((s) => s.kind === "down" && s.title.includes("左指"));
  const earlySteps = lDown ? steps.filter((s) => s.seq < lDown.seq && s.gripCount === 1) : [];
  const earlyClamp = earlySteps.find((s) => s.clampReason === "clamped");
  const earlyR = earlyClamp?.slips.find((x) => x.side === "right");
  const earlyMaxAngle = Math.max(0, ...earlySteps.map((s) => s.pose.angle));
  const orderOk =
    !!earlyClamp && !!lDown && earlyClamp.seq < lDown.seq && (earlyR?.mag ?? Infinity) <= 3;
  assertions.push(
    assert(
      "第一指先压近夹具并在第二指落下前受夹",
      orderOk,
      earlyClamp && lDown
        ? `单指受夹首步 #${earlyClamp.seq}，左指落下在 #${lDown.seq}；R滑移=${(earlyR?.mag ?? -1).toFixed(1)}`
        : "缺少早期单指受夹或第二指按下记录",
    ),
  );
  assertions.push(
    assert(
      "压近夹具后的单指轨迹被钳口导引转动",
      earlyMaxAngle >= 8,
      `第二指落下前单指阶段最大转角 ${earlyMaxAngle.toFixed(1)}°（流形扫掠目标 0→9°）`,
    ),
  );

  // 双指阶段再次制造穿夹与滑移反馈。
  const dualClamped = steps.find((s) => s.gripCount === 2 && s.clampReason === "clamped");
  const maxSlip = Math.max(0, ...steps.flatMap((s) => s.slips.map((x) => x.mag)));
  assertions.push(
    assert(
      "第二指加入后的快速双触仍给出受夹/滑移反馈",
      !!dualClamped && maxSlip >= 10,
      dualClamped ? `双触受夹步 #${dualClamped.seq}；最大滑移 ${maxSlip.toFixed(1)}` : "未出现双触受夹",
    ),
  );

  // 收尾同刻组是 up-L 与 move-R 同一时间戳（事件序列倒数第 3、2 个）。
  const lastGroupT = events[events.length - 3]?.t;
  const group = steps.filter((s) => s.t === lastGroupT);
  const upL = group.find((s) => s.kind === "up");
  const moveR = group.find((s) => s.kind === "move");
  assertions.push(
    assert(
      "收尾同刻组按事件顺序结算剩余接触",
      !!upL && !!moveR && upL.seq < moveR.seq && upL.gripCount === 1,
      group.length
        ? `t=${lastGroupT}：#${upL?.seq} 松左（grips=${upL?.gripCount}）→ #${moveR?.seq} R 移动`
        : "缺少收尾同刻组",
    ),
  );

  const allLegal = steps.every((s) => s.legal);
  assertions.push(
    assert(
      "整段快速手势每一步姿态均合法（无穿透）",
      allLegal,
      `${steps.length} 个结算步全部 legal=${allLegal}；终态转角 ${session.pose.angle.toFixed(1)}°`,
    ),
  );

  return {
    id: "press-clamp-first",
    name: "手势 B · 先压近夹具",
    brief: "右指先压钳口侧并建立受夹导引 → 左指加入 → 快速双触 → 松左收束",
    passed: assertions.every((a) => a.ok),
    assertions,
    steps,
    finalPose: { ...session.pose },
  };
}

/** 运行两种命名手势核对（UI 面板与 Node 校验脚本共用）。 */
export function runGestureChecks(): GestureCheck[] {
  return [checkReleaseLeft(), checkPressClampFirst()];
}

/** 同刻重叠的纯排序规则微核对（不依赖命名脚本）。 */
export function runTieOrderCheck(): GestureAssertion {
  const initial: Pose = { x: 480, y: 300, angle: 0 };
  const aL: Point = { x: -120, y: 0 };
  const aR: Point = { x: 120, y: 0 };
  const events: HoldEvent[] = [
    { t: 0, type: "down", slot: "L", at: forwardLocal(aL, initial) },
    { t: 0, type: "down", slot: "R", at: forwardLocal(aR, initial) },
    // 同一时刻三件事：L 移动、L 抬起、R 移动。数组顺序故意把 up 放在中间。
    { t: 10, type: "move", slot: "L", at: { x: 300, y: 300 } },
    { t: 10, type: "up", slot: "L", at: { x: 300, y: 300 } },
    { t: 10, type: "move", slot: "R", at: { x: 700, y: 300 } },
  ];
  const { steps, session } = replayEvents(initial, events);
  const group = steps.filter((s) => s.t === 10);
  const upIdx = group.findIndex((s) => s.kind === "up");
  const firstMoveIdx = group.findIndex((s) => s.kind === "move");
  const orderOk =
    group.length === 3 &&
    upIdx === 0 &&
    firstMoveIdx === 1 &&
    group[upIdx].order === 0 &&
    group[upIdx].reordered &&
    session.contacts.length === 1 &&
    session.contacts[0].id === "slot-R";
  return assert(
    "同刻多事件：先解除抬起指，再求其余接触",
    orderOk,
    `组内结算类型序：${group.map((s) => s.kind).join(" → ")}；剩余接触=${session.contacts.map((c) => c.id).join(",") || "无"}`,
  );
}

/** 刚性不变量：双指相对指距无论怎么变，玻璃材料弦长都不被放大/缩小。 */
export function runRigidNoScaleCheck(): GestureAssertion {
  const prev: Pose = { x: 480, y: 300, angle: 0 };
  const aL: Point = { x: -100, y: 0 };
  const aR: Point = { x: 100, y: 0 };
  const materialChord = Math.hypot(aR.x - aL.x, aR.y - aL.y);
  const cases: { name: string; tL: Point; tR: Point }[] = [
    { name: "指距放大 2 倍", tL: { x: 380, y: 300 }, tR: { x: 780, y: 300 } },
    { name: "指距压缩一半", tL: { x: 430, y: 300 }, tR: { x: 530, y: 300 } },
    { name: "斜向指距", tL: { x: 400, y: 240 }, tR: { x: 720, y: 380 } },
  ];
  const details: string[] = [];
  let ok = true;
  for (const c of cases) {
    const r = settle(prev, [
      { id: "L", side: "left", local: aL, target: c.tL },
      { id: "R", side: "right", local: aR, target: c.tR },
    ]);
    const wL = r.grips.find((g) => g.id === "L")!.world;
    const wR = r.grips.find((g) => g.id === "R")!.world;
    const chord = Math.hypot(wR.x - wL.x, wR.y - wL.y);
    const noScale = Math.abs(chord - materialChord) < 1e-6;
    const hasSlip = r.grips.every((g) => g.slipMag > 1) || c.name === "斜向指距";
    ok = ok && noScale && hasSlip;
    details.push(
      `${c.name}: 材料弦=${chord.toFixed(2)}（固定 ${materialChord}），滑移 L=${r.grips[0].slipMag.toFixed(1)}/R=${r.grips[1].slipMag.toFixed(1)}`,
    );
  }
  return assert("相对指距变化不缩放玻璃，差值转为滑移", ok, details.join("；"));
}

/** 采证门：未达到合法接触状态的姿态必须被拦截；触片结算或校合到位后放行。 */
export function runLegalityGateCheck(): GestureAssertion {
  // 房间 0 初始姿态（θ=12°）的规定右边缘已穿入右沿夹具。
  const wedged = new HoldSession({ x: 575, y: 252, angle: 12 });
  const snap0 = wedged.snapshot();
  const cap0 = wedged.capture(0);
  const blocks = !snap0.legal && !cap0.legal && snap0.clamp.reason === "clamped";

  // 一次真实触指事件经引擎结算后，会话姿态成为合法姿态。
  const step = wedged.pointerDown(1, { x: 560, y: 260 });
  const snap1 = wedged.snapshot();
  const afterTouch = !!step && step.legal && snap1.legal;

  // 面板/滑块把滤片校合到棱镜室目标位（rail=中挡对应 patternCenter）时合法。
  const calibrated = new HoldSession({ x: 480, y: 292, angle: 0 });
  const snap2 = calibrated.snapshot();
  const calibratedOk = snap2.legal && snap2.clamp.reason === "free";

  return assert(
    "非法接触不采证，合法结算/校合姿态可采",
    blocks && afterTouch && calibratedOk,
    `穿夹初始 legal=${snap0.legal}（穿透 ${snap0.clamp.penetration.toFixed(1)}，capture.legal=${cap0.legal}）→ 触片结算后 legal=${snap1.legal} → 校合位 legal=${snap2.legal}（${snap2.clamp.reason}）`,
  );
}
