export { HoldPanel, HoldHud } from "./ui/HoldPanel";
export { drawHoldOverlay } from "./ui/drawHold";
export { HoldSession, replayEvents, describeSnapshot, SIDE_LABEL } from "./model/session";
export type { HoldEvent, ScriptSlot } from "./model/session";
export { settle, solveDemandPose, solveSingleGripClamp, heldFocus } from "./model/engine";
export type { Contact, SettleResult } from "./model/engine";
export {
  runGestureChecks,
  runTieOrderCheck,
  runRigidNoScaleCheck,
  buildReleaseLeftScript,
  buildPressClampFirstScript,
} from "./model/gestures";
export type { GestureCheck, GestureAssertion } from "./model/gestures";
