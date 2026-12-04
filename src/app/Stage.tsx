import { useEffect, useMemo, useRef, useState } from "react";
import type { PointerEvent as ReactPointerEvent } from "react";
import { Minus, Plus, ScanLine } from "lucide-react";
import { clamp, toWorld, viewport } from "@/shared/space";
import type {
  HoldSnapshot,
  LayerMode,
  Point,
  Pose,
  Room,
  RoomRun,
} from "@/shared/types";
import { hitFilter, nudge } from "@/features/filter";
import { drawPlate, makeTexture } from "@/features/patterns";
import { drawHoldOverlay, HoldHud } from "@/features/hold";

interface Props {
  room: Room;
  run: RoomRun;
  mode: LayerMode;
  zoom: number;
  ready: boolean;
  hold: HoldSnapshot;
  onZoom: (zoom: number) => void;
  onPose: (pose: Pose) => void;
  onScan: (point: Point) => void;
  onHoldDown: (pointerId: number, at: Point) => void;
  onHoldMove: (pointerId: number, at: Point) => void;
  onHoldUp: (pointerId: number) => void;
  onHoldCancel: (pointerId: number) => void;
}
interface PointerInfo {
  at: Point;
  moved: boolean;
}
export function Stage({
  room,
  run,
  mode,
  zoom,
  ready,
  hold,
  onZoom,
  onPose,
  onScan,
  onHoldDown,
  onHoldMove,
  onHoldUp,
  onHoldCancel,
}: Props) {
  const canvas = useRef<HTMLCanvasElement>(null);
  const pointers = useRef(new Map<number, PointerInfo>());
  const [size, setSize] = useState({ width: 960, height: 600 });
  // 缩放锚点始终是真实持片位置（有触指取材料点均值，否则取片心）。
  const view = viewport(size.width, size.height, zoom, hold.focus);
  const texture = useMemo(
    () => makeTexture(room, run.rail, run.pose, mode),
    [room, run.rail, run.pose, mode],
  );
  useEffect(() => {
    const node = canvas.current;
    if (!node) return;
    const observer = new ResizeObserver(([entry]) =>
      setSize({
        width: entry.contentRect.width,
        height: entry.contentRect.height,
      }),
    );
    observer.observe(node);
    return () => observer.disconnect();
  }, []);
  useEffect(() => {
    const node = canvas.current;
    const ctx = node?.getContext("2d");
    if (!node || !ctx) return;
    const dpr = Math.min(2, window.devicePixelRatio || 1);
    node.width = Math.max(1, Math.round(size.width * dpr));
    node.height = Math.max(1, Math.round(size.height * dpr));
    ctx.scale(dpr, dpr);
    ctx.fillStyle = "#242a24";
    ctx.fillRect(0, 0, size.width, size.height);
    ctx.translate(view.x, view.y);
    ctx.scale(view.scale, view.scale);
    drawPlate(ctx, texture, run.pose, ready);
    drawHoldOverlay(ctx, run.pose, hold);
  }, [
    size,
    view.x,
    view.y,
    view.scale,
    texture,
    run.pose,
    ready,
    hold,
  ]);
  function point(event: ReactPointerEvent<HTMLCanvasElement>) {
    const rect = event.currentTarget.getBoundingClientRect();
    return toWorld(
      { x: event.clientX - rect.left, y: event.clientY - rect.top },
      view,
    );
  }
  return (
    <section className="stage" aria-label="光学观察台">
      <canvas
        ref={canvas}
        tabIndex={0}
        aria-label="可双指拖动与旋转的透明滤片画布"
        onPointerDown={(event) => {
          if (event.button !== 0) return;
          const anchor = point(event);
          if (mode === "plate" || !hitFilter(anchor, run.pose)) return;
          try {
            event.currentTarget.setPointerCapture(event.pointerId);
          } catch {
            // 合成事件或指针已失效时捕获可能抛错；不影响本次接触结算。
          }
          pointers.current.set(event.pointerId, { at: anchor, moved: false });
          onHoldDown(event.pointerId, anchor);
        }}
        onPointerMove={(event) => {
          const info = pointers.current.get(event.pointerId);
          if (!info) return;
          const where = point(event);
          if (!info.moved && Math.hypot(where.x - info.at.x, where.y - info.at.y) >= 3) {
            info.moved = true;
          }
          onHoldMove(event.pointerId, where);
        }}
        onPointerUp={(event) => {
          const info = pointers.current.get(event.pointerId);
          pointers.current.delete(event.pointerId);
          onHoldUp(event.pointerId);
          if (info && !info.moved) onScan(point(event));
        }}
        onPointerCancel={(event) => {
          pointers.current.delete(event.pointerId);
          onHoldCancel(event.pointerId);
        }}
        onLostPointerCapture={(event) => {
          if (pointers.current.has(event.pointerId)) {
            pointers.current.delete(event.pointerId);
            onHoldCancel(event.pointerId);
          }
        }}
        onKeyDown={(event) => {
          if (mode === "plate") return;
          const direction = {
            ArrowLeft: ["x", -1],
            ArrowRight: ["x", 1],
            ArrowUp: ["y", -1],
            ArrowDown: ["y", 1],
            "[": ["angle", -1],
            "]": ["angle", 1],
          } as const;
          const input = direction[event.key as keyof typeof direction];
          if (!input) return;
          event.preventDefault();
          onPose(
            nudge(run.pose, input[0], input[1] * (event.shiftKey ? 10 : 1)),
          );
        }}
      />
      <div className="stage-label">
        <ScanLine size={16} />
        <span>观察台 / {room.code}</span>
      </div>
      <HoldHud hold={hold} />
      <div className="zoom-control" aria-label="画面缩放">
        <button
          onClick={() => onZoom(clamp(zoom - 0.25, 1, 2))}
          disabled={zoom <= 1}
          aria-label="缩小"
          title="缩小"
        >
          <Minus size={17} />
        </button>
        <output>{Math.round(zoom * 100)}%</output>
        <button
          onClick={() => onZoom(clamp(zoom + 0.25, 1, 2))}
          disabled={zoom >= 2}
          aria-label="放大"
          title="放大（围绕真实持片位置）"
        >
          <Plus size={17} />
        </button>
      </div>
    </section>
  );
}
