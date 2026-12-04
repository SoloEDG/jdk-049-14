import { useCallback, useEffect, useLayoutEffect, useRef, useState } from "react";
import type { HoldSnapshot, LayerMode, Point, Pose } from "@/shared/types";
import {
  currentRun,
  getRoom,
  hasFinding,
  isOpen,
  loadGame,
  saveGame,
  updateRun,
  collect,
  freshRun,
} from "@/features/progress";
import { inspect, scan } from "@/features/clues";
import { validDetent } from "@/features/mechanism";
import { HoldSession } from "@/features/hold/model/session";
export function useGame() {
  const [game, setGame] = useState(loadGame);
  const [mode, setMode] = useState<LayerMode>("combined");
  const [zoom, setZoom] = useState(1);
  const [saved, setSaved] = useState(true);
  const room = getRoom(game.active);
  const run = currentRun(game);
  const reading = inspect(room, run, mode);
  const collected = hasFinding(game, room.id);

  // 双触持片会话：与浏览器指针事件共用纯引擎；权威姿态仍镜像到 game.run.pose。
  const sessionRef = useRef<HoldSession | null>(null);
  if (sessionRef.current === null) {
    sessionRef.current = new HoldSession(currentRun(game).pose);
  }
  const [hold, setHold] = useState<HoldSnapshot>(() =>
    sessionRef.current!.snapshot(),
  );
  const refreshHold = useCallback(() => {
    if (sessionRef.current) setHold(sessionRef.current.snapshot());
  }, []);

  // 切换档案室：以目标房间的运行姿态重建持片会话（布局阶段完成，避免绘制旧会话帧）。
  useLayoutEffect(() => {
    const next = currentRun(game);
    const session = new HoldSession(next.pose);
    session.setRail(next.rail);
    sessionRef.current = session;
    setHold(session.snapshot());
    // 仅在 active 房间变化时重建。
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [game.active]);

  useEffect(() => {
    sessionRef.current?.setRail(run.rail);
  }, [run.rail]);

  useEffect(() => {
    setSaved(saveGame(game));
  }, [game]);
  const select = (id: string) => {
    if (!isOpen(game, id)) return;
    setGame((prev) => ({ ...prev, active: id }));
    setMode("combined");
    setZoom(1);
  };
  /**
   * 姿态写入。来自持片结算的姿态由会话已持有，不再回灌；
   * 来自滑块/键盘/复位的外部姿态同步进会话（无触指时直接成为新基准）。
   */
  const pose = useCallback((value: Pose, fromHold = false) => {
    setGame((prev) => updateRun(prev, { pose: value }));
    if (!fromHold) {
      sessionRef.current?.syncPose(value);
      refreshHold();
    }
  }, [refreshHold]);
  const setRail = (rail: number) => {
    if (validDetent(rail)) setGame((prev) => updateRun(prev, { rail }));
  };

  const holdDown = useCallback(
    (pointerId: number, at: Point) => {
      const step = sessionRef.current?.pointerDown(pointerId, at);
      if (step) pose(step.pose, true);
      refreshHold();
    },
    [pose, refreshHold],
  );
  const holdMove = useCallback(
    (pointerId: number, at: Point) => {
      const step = sessionRef.current?.pointerMove(pointerId, at);
      if (step) pose(step.pose, true);
      refreshHold();
    },
    [pose, refreshHold],
  );
  const holdUp = useCallback(
    (pointerId: number) => {
      const step = sessionRef.current?.pointerUp(pointerId);
      if (step) pose(step.pose, true);
      refreshHold();
    },
    [pose, refreshHold],
  );
  const holdCancel = useCallback(
    (pointerId: number) => {
      const step = sessionRef.current?.pointerCancel(pointerId);
      if (step) pose(step.pose, true);
      refreshHold();
    },
    [pose, refreshHold],
  );

  const onScan = (point?: Point) =>
    setGame((prev) => {
      const activeRoom = getRoom(prev.active);
      const activeRun = currentRun(prev);
      const capture = sessionRef.current?.capture(activeRun.rail) ?? null;
      // 未达到合法接触状态（如滤片穿入夹具）的可读图不采。
      if (capture && !capture.legal) return prev;
      const finding = scan(activeRoom, activeRun, mode, point, capture);
      return finding ? collect(prev, finding) : prev;
    });
  const reset = () => {
    const fresh = freshRun(game.active);
    setGame((prev) => updateRun(prev, { pose: fresh.pose }));
    sessionRef.current?.syncPose(fresh.pose);
    refreshHold();
  };
  const hint = () =>
    setGame((prev) =>
      updateRun(prev, { hints: Math.min(3, currentRun(prev).hints + 1) }),
    );
  return {
    game,
    mode,
    setMode,
    zoom,
    setZoom,
    saved,
    room,
    run,
    reading,
    collected,
    hold,
    select,
    pose,
    setRail,
    holdDown,
    holdMove,
    holdUp,
    holdCancel,
    onScan,
    reset,
    hint,
  };
}
