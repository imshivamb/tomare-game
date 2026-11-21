/**
 * Every tuning knob for the braking feel lives here.
 * Units: metres, seconds, m/s internally; km/h and km/h/s only at the edges (notch table, display).
 */

/** Fixed simulation rate. Never derive it from wall-clock time. */
export const TICK_HZ = 60;
export const DT = 1 / TICK_HZ;

/** km/h → m/s factor (exact division, no transcendental maths). */
export const KMH = 1 / 3.6;

/** Gravity for gradients, m/s². */
export const G = 9.81;

/**
 * Brake lag time constant in seconds. Applied brake moves toward the notch target by
 * (target − current) · DT / BRAKE_LAG_S each tick: ~63% of the change after 0.4 s, ~86% after 0.8 s.
 */
export const BRAKE_LAG_S = 0.4;

/** Rolling resistance, always on, km/h/s. Small, so a released train keeps rolling. */
export const COAST_DRAG_KMHS = 0.05;

/** While the wheels slip, braking force drops to this fraction of the grip limit. */
export const SLIP_FORCE = 0.5;
/** Slip ends once the (lagged) brake demand falls below this fraction of the grip limit. */
export const SLIP_RECOVER = 0.95;

/** "Final second": the train would stop within this many seconds at its current felt decel. */
export const FINAL_WINDOW_S = 1;

/** Hard cap so a run always ends: if the judged door gets this far past the mark, the attempt is over. */
export const RUNAWAY_PAST_MARK_M = 40;
