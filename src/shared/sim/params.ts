/**
 * Every tuning knob for the braking feel lives here.
 * Units: metres, seconds, m/s internally; km/h and km/h/s only at the edges (notch table, display).
 */

/** Fixed simulation rate. Never derive it from wall-clock time. */
export const TICK_HZ = 60;
export const DT = 1 / TICK_HZ;

/** km/h → m/s factor (exact division, no transcendental maths). */
export const KMH = 1 / 3.6;

/**
 * Brake lag time constant in seconds. Applied decel moves toward the notch target by
 * (target − current) · DT / BRAKE_LAG_S each tick: ~63% of the change after 0.4 s, ~86% after 0.8 s.
 */
export const BRAKE_LAG_S = 0.4;

/** Rolling resistance while coasting in N, km/h/s. Small, so a released train keeps rolling. */
export const COAST_DRAG_KMHS = 0.05;

/** Hard cap so a run always ends: if the judged door gets this far past the mark, the attempt is over. */
export const RUNAWAY_PAST_MARK_M = 60;
