export { RailControl } from "./ui/RailControl";
export { patternCenter, phaseBias } from "./lib/rail";
export { validDetent, plateSeated } from "./model/detents";
export {
  CLAMP_FACE,
  CLAMP_NORMAL,
  CLAMP_TOUCH_EPS,
  CLAMP_PUSH_EPS,
  clampFaceSegment,
  evaluateClamp,
  pushOutClamp,
  toClampContact,
} from "./lib/clamp";
export type { ClampEvaluation } from "./lib/clamp";
