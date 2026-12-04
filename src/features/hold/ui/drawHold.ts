import type { HoldSnapshot, Pose } from "../../../shared/types";
import { CLAMP_FACE, CLAMP_NORMAL } from "../../mechanism/lib/clamp";
import { HALF_H, HALF_W, SLIP_EPS } from "../lib/geometry";

const AMBER = "#ffb454";
const AMBER_GLOW = "rgba(255,157,92,0.55)";
const GRIP_OK = "#8fe3b0";
const INK = "#0e140e";
const PAPER = "#f4f8e9";

function pill(
  ctx: CanvasRenderingContext2D,
  text: string,
  x: number,
  y: number,
  fg: string,
  bg = "rgba(18,26,18,0.82)",
  align: CanvasTextAlign = "center",
) {
  ctx.font = '600 12px "PingFang SC", "Microsoft YaHei", sans-serif';
  const w = ctx.measureText(text).width + 14;
  const h = 19;
  let px = x - w / 2;
  if (align === "left") px = x;
  if (align === "right") px = x - w;
  const py = y - h / 2;
  ctx.fillStyle = bg;
  ctx.strokeStyle = "rgba(220,232,190,0.35)";
  ctx.lineWidth = 1;
  ctx.beginPath();
  ctx.roundRect(px, py, w, h, 4);
  ctx.fill();
  ctx.stroke();
  ctx.fillStyle = fg;
  ctx.textAlign = "center";
  ctx.textBaseline = "middle";
  ctx.fillText(text, px + w / 2, py + h / 2 + 0.5);
}

function drawClampBody(ctx: CanvasRenderingContext2D, hold: HoldSnapshot) {
  const { x, y0, y1 } = CLAMP_FACE;
  const active = hold.clamp.constrained;
  const touching = hold.clamp.reason === "touching";
  const faceColor = active ? AMBER : touching ? "#e8c46a" : "#8b987e";

  // 夹具立柱 + 底座（连到底部滑轨刻度线）。
  ctx.save();
  ctx.fillStyle = "#2a342a";
  ctx.strokeStyle = "#93a083";
  ctx.lineWidth = 1.5;
  ctx.beginPath();
  ctx.roundRect(x + 4, y0 - 18, 40, y1 - y0 + 36, 5);
  ctx.fill();
  ctx.stroke();
  ctx.fillStyle = "#222b22";
  ctx.fillRect(x + 16, y1 + 18, 16, 548 - (y1 + 18));
  ctx.strokeStyle = "#6f7d66";
  ctx.strokeRect(x + 10, 540, 30, 12);

  // 钳口接触线（规定边缘接触的那一段）。
  ctx.shadowColor = active ? AMBER_GLOW : "transparent";
  ctx.shadowBlur = active ? 16 : 0;
  ctx.strokeStyle = faceColor;
  ctx.lineWidth = active ? 4 : 2.5;
  ctx.beginPath();
  ctx.moveTo(x, y0);
  ctx.lineTo(x, y1);
  ctx.stroke();
  ctx.shadowBlur = 0;
  // 钳口齿纹。
  ctx.strokeStyle = faceColor;
  ctx.lineWidth = 1.5;
  for (let y = y0 + 8; y < y1; y += 14) {
    ctx.beginPath();
    ctx.moveTo(x + 2, y);
    ctx.lineTo(x + 12, y + 6);
    ctx.stroke();
  }
  ctx.restore();

  pill(ctx, "边缘夹具", x + 24, y0 - 30, active ? AMBER : "#cdd8b8", "rgba(24,32,24,0.85)");

  // 实际接触点 + 约束法线。
  const cp = hold.clamp.point;
  if (cp && hold.clamp.engaged) {
    ctx.save();
    ctx.strokeStyle = active ? AMBER : "#e8c46a";
    ctx.fillStyle = active ? AMBER : "#e8c46a";
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.arc(cp.x, cp.y, 7, 0, Math.PI * 2);
    ctx.stroke();
    ctx.beginPath();
    ctx.arc(cp.x, cp.y, 2.6, 0, Math.PI * 2);
    ctx.fill();
    // 法线箭头（指向自由侧 = CLAMP_NORMAL）。
    const n = CLAMP_NORMAL;
    const len = 30;
    const ex = cp.x + n.x * len;
    const ey = cp.y + n.y * len;
    const bx = ex - n.x * 9;
    const by = ey - n.y * 9;
    const px = -n.y;
    const py = n.x;
    ctx.strokeStyle = active ? AMBER : "#e8c46a";
    ctx.fillStyle = active ? AMBER : "#e8c46a";
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.moveTo(cp.x + n.x * 9, cp.y + n.y * 9);
    ctx.lineTo(ex, ey);
    ctx.stroke();
    ctx.beginPath();
    ctx.moveTo(ex, ey);
    ctx.lineTo(bx + px * 5, by + py * 5);
    ctx.lineTo(bx - px * 5, by - py * 5);
    ctx.closePath();
    ctx.fill();
    ctx.restore();
    if (active) pill(ctx, "实际受夹 · 沿边滑移", cp.x - 86, cp.y - 22, AMBER, "rgba(40,26,12,0.88)", "right");
    else pill(ctx, "边缘接触", cp.x - 86, cp.y - 22, "#e8c46a", "rgba(24,32,24,0.85)", "right");
  }
}

/** 高亮滤片的规定受夹边（右边）。 */
function drawPrescribedEdge(ctx: CanvasRenderingContext2D, pose: Pose, hold: HoldSnapshot) {
  const active = hold.clamp.constrained;
  const touching = hold.clamp.reason === "touching";
  const color = active ? AMBER : touching ? "#e8c46a" : "rgba(201,214,168,0.75)";
  ctx.save();
  ctx.translate(pose.x, pose.y);
  ctx.rotate((pose.angle * Math.PI) / 180);
  ctx.strokeStyle = color;
  ctx.lineWidth = active ? 3.5 : 2.5;
  ctx.setLineDash([12, 8]);
  if (active) {
    ctx.shadowColor = AMBER_GLOW;
    ctx.shadowBlur = 14;
  }
  ctx.beginPath();
  ctx.moveTo(HALF_W, -HALF_H);
  ctx.lineTo(HALF_W, HALF_H);
  ctx.stroke();
  ctx.setLineDash([]);
  ctx.shadowBlur = 0;
  // 规定边两端的夹持刻痕。
  ctx.fillStyle = color;
  for (const y of [-HALF_H, HALF_H]) {
    ctx.fillRect(HALF_W - 3, y - 9, 6, 18);
  }
  ctx.restore();
}

function drawGrip(ctx: CanvasRenderingContext2D, g: HoldSnapshot["grips"][number]) {
  const sliding = g.slipMag > SLIP_EPS;
  const color = sliding ? AMBER : GRIP_OK;
  const sideText = g.side === "left" ? "左指" : g.side === "right" ? "右指" : "持指";

  // 滑移向量：手指目标 → 材料点实际位置（画在两点之间，箭头指向手指）。
  if (sliding) {
    ctx.save();
    ctx.strokeStyle = AMBER;
    ctx.lineWidth = 2.5;
    ctx.setLineDash([7, 5]);
    ctx.beginPath();
    ctx.moveTo(g.world.x, g.world.y);
    ctx.lineTo(g.target.x, g.target.y);
    ctx.stroke();
    ctx.setLineDash([]);
    const ang = Math.atan2(g.target.y - g.world.y, g.target.x - g.world.x);
    const ax = g.target.x - Math.cos(ang) * 16;
    const ay = g.target.y - Math.sin(ang) * 16;
    ctx.fillStyle = AMBER;
    ctx.beginPath();
    ctx.moveTo(g.target.x, g.target.y);
    ctx.lineTo(ax - Math.sin(ang) * 5, ay + Math.cos(ang) * 5);
    ctx.lineTo(ax + Math.sin(ang) * 5, ay - Math.cos(ang) * 5);
    ctx.closePath();
    ctx.fill();
    ctx.restore();
    const mx = (g.world.x + g.target.x) / 2;
    const my = (g.world.y + g.target.y) / 2 - 12;
    pill(ctx, `滑移 ${g.slipMag.toFixed(0)}`, mx, my, AMBER, "rgba(40,26,12,0.9)");
  }

  // 材料点（片面被压住的位置，刚性随片运动）。
  ctx.save();
  ctx.fillStyle = INK;
  ctx.strokeStyle = PAPER;
  ctx.lineWidth = 2;
  ctx.beginPath();
  ctx.arc(g.world.x, g.world.y, 6, 0, Math.PI * 2);
  ctx.fill();
  ctx.stroke();
  ctx.fillStyle = color;
  ctx.beginPath();
  ctx.arc(g.world.x, g.world.y, 2.4, 0, Math.PI * 2);
  ctx.fill();
  ctx.restore();

  // 手指当前位置环。
  ctx.save();
  ctx.fillStyle = sliding ? "rgba(255,180,84,0.14)" : "rgba(143,227,176,0.14)";
  ctx.strokeStyle = color;
  ctx.lineWidth = 3;
  ctx.beginPath();
  ctx.arc(g.target.x, g.target.y, 15, 0, Math.PI * 2);
  ctx.fill();
  ctx.stroke();
  ctx.lineWidth = 1.5;
  ctx.beginPath();
  ctx.arc(g.target.x, g.target.y, 19, 0, Math.PI * 2);
  ctx.globalAlpha = 0.5;
  ctx.stroke();
  ctx.restore();

  pill(
    ctx,
    sliding ? `${sideText}·未跟手` : `${sideText}·咬住`,
    g.target.x,
    g.target.y - 30,
    color,
    sliding ? "rgba(40,26,12,0.9)" : "rgba(16,32,22,0.88)",
  );
}

/** 在世界变换内绘制全部双触/夹具反馈层。 */
export function drawHoldOverlay(
  ctx: CanvasRenderingContext2D,
  pose: Pose,
  hold: HoldSnapshot,
) {
  drawClampBody(ctx, hold);
  drawPrescribedEdge(ctx, pose, hold);
  for (const g of hold.grips) drawGrip(ctx, g);
}
