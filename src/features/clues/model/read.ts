import type {
  Finding,
  HoldCapture,
  LayerMode,
  Point,
  Room,
  RoomRun,
} from "@/shared/types";
import { alignment } from "@/features/patterns";
import { hitFilter } from "@/features/filter";
import { plateSeated } from "@/features/mechanism";
export function inspect(room: Room, run: RoomRun, mode: LayerMode) {
  const { center, distance, angle, contrast } = alignment(
    room,
    run.rail,
    run.pose,
  );
  const seated = plateSeated(room, run.rail);
  const ready =
    mode === "combined" &&
    seated &&
    distance <= 28 &&
    angle <= 0.85 &&
    contrast >= 0.8 &&
    hitFilter(center, run.pose);
  const quality = Math.round(
    Math.min(
      1,
      Math.exp(-distance / 132 - angle / 19) *
        (seated ? 1 : 0.62) *
        (0.5 + 0.5 * contrast),
    ) * 100,
  );
  return { center, ready, quality };
}
/**
 * 采集印记。
 * hold 为当前双触/夹具结算留存的夹持姿态：未达到合法接触状态
 * （存在夹具穿透等）的可读图一律不采；采到的线索连同当时的夹持姿态一起存档。
 */
export function scan(
  room: Room,
  run: RoomRun,
  mode: LayerMode,
  point?: Point,
  hold?: HoldCapture | null,
): Finding | null {
  const reading = inspect(room, run, mode);
  if (!reading.ready) return null;
  if (hold && !hold.legal) return null;
  if (
    point &&
    Math.hypot(point.x - reading.center.x, point.y - reading.center.y) > 87
  )
    return null;
  return {
    roomId: room.id,
    token: room.token,
    pose: { ...run.pose },
    rail: run.rail,
    hold: hold ? (JSON.parse(JSON.stringify(hold)) as HoldCapture) : undefined,
  };
}
