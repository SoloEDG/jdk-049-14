export type Point = { x: number; y: number };
export type Pose = Point & { angle: number };
export type LayerMode = "combined" | "plate" | "filter";
export type SymbolName = "diamond" | "arrow" | "gate";
export interface Room {
  id: string;
  name: string;
  material: string;
  code: string;
  glyph: SymbolName;
  token: string;
  period: number;
  angle: number;
  target: Point;
  initial: Pose;
  requiredRail: number;
}
export interface RoomRun {
  pose: Pose;
  rail: number;
  hints: number;
}
/** 单个触指在滤片上压住的材料点（滤片局部坐标，随刚性片体运动）。 */
export interface GripRecord {
  /** 会话内稳定的接触标识（运行时为 pointerId，脚本为 L/R）。 */
  id: string;
  /** 左指 / 右指 / 单指持片。左右按材料局部 x 排序，不随手指交叉改变。 */
  side: "left" | "right" | "held";
  pointerId: number | null;
  /** 按下瞬间捕获的片面材料坐标，之后永不改变（一指抬起后另一指仍抓同一点）。 */
  local: Point;
  /** 手指当前命令位置（世界坐标）。 */
  target: Point;
  /** 刚性结算后该材料点实际所在的世界位置。 */
  world: Point;
  /** 滑移向量 = 手指位置 − 材料点实际位置；非零表示手指在动而片面未跟上。 */
  slip: Point;
  slipMag: number;
  /** gripped：材料点咬住手指；sliding：存在可感知滑移（含指距失配与夹具阻挡）。 */
  state: "gripped" | "sliding";
}
/** 夹具规定边缘的接触/受夹状态。 */
export interface ClampContact {
  /** 规定边缘与钳口处于接触带（含穿透）。 */
  engaged: boolean;
  /** 当前确实在约束运动（接触并参与了姿态结算/投影）。 */
  constrained: boolean;
  /** 实际接触点（世界坐标）。 */
  point: Point | null;
  /** 接触点对应的滤片局部坐标。 */
  localPoint: Point | null;
  /** 约束法线（指向自由侧）。 */
  normal: Point;
  /** 有符号间隙：钳口线 x − 规定边缘最凸点 x；正为未接触。 */
  gap: number;
  /** 穿透深度（世界单位）。 */
  penetration: number;
  /** free：未接触；touching：刚接触；clamped：实际受夹（有约束）。 */
  reason: "free" | "touching" | "clamped";
  /** 结算备注（供连续反馈展示）。 */
  note: string;
}
export interface HoldStep {
  seq: number;
  t: number;
  kind: "down" | "move" | "up" | "sync" | "group";
  title: string;
  /** 同一时刻事件组内的结算次序（0 最先）。 */
  order: number;
  reordered: boolean;
  pose: Pose;
  gripCount: number;
  slips: { id: string; side: GripRecord["side"]; mag: number }[];
  clampReason: ClampContact["reason"];
  clampPoint: Point | null;
  legal: boolean;
  note: string;
}
/** 给 React 层的只读快照。 */
export interface HoldSnapshot {
  rev: number;
  active: boolean;
  gripCount: number;
  grips: GripRecord[];
  clamp: ClampContact;
  legal: boolean;
  /** 缩放锚点：真实持片位置（有触指取材料点世界位置均值，否则取片心）。 */
  focus: Point;
  log: HoldStep[];
  lastNote: string;
}
/** 采证时留存的夹持姿态（线索档案保留当时的双触/受夹状态）。 */
export interface HoldCapture {
  rail: number;
  pose: Pose;
  legal: boolean;
  grips: Pick<GripRecord, "id" | "side" | "local" | "target" | "world" | "slipMag" | "state">[];
  clamp: ClampContact;
  capturedAt: number;
}
export interface Finding {
  roomId: string;
  token: string;
  rail: number;
  pose: Pose;
  hold?: HoldCapture;
}
export interface GameSave {
  active: string;
  rooms: Record<string, RoomRun>;
  findings: Finding[];
}
export interface Viewport {
  width: number;
  height: number;
  scale: number;
  x: number;
  y: number;
}
