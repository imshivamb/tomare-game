import { DT, KMH } from './params';
import type { SimState } from './sim';
import type { Station } from './station';

/** Scoring thresholds. Tune here. */
export const SCORE = {
  /** Within this many cm of the mark = full precision points. */
  precisionPerfectCm: 5,
  /** Points fall linearly to 0 at this distance (and > 5 m short is a fail). */
  precisionZeroCm: 500,
  stopShortFailM: 5,
  punctualPerfectS: 0.5,
  lateFailS: 15,
  /** Applied decel at standstill, km/h/s. At or below = perfectly smooth (B1 or eased off). */
  comfortPerfectKmhs: 0.7,
  /** At or above = passengers fall over (B6+ held into the stop; B6 only approaches 3.6 through the lag). */
  comfortFallKmhs: 3.4,
  goldCm: 10,
  goldLateS: 1,
  goldComfort: 80,
  silverCm: 50,
} as const;

export type Fail = 'overrun' | 'short' | 'late' | 'fell';
export type Medal = 'gold' | 'silver' | null;

export type StopScore = {
  /** Judged door vs mark, cm. Positive = past the mark. */
  offsetCm: number;
  /** Arrival vs timetable, s. Positive = late. */
  lateS: number;
  /** Applied decel at the instant of stopping, km/h/s. */
  stopJerkKmhs: number;
  /** 0..100 each. */
  precision: number;
  punctuality: number;
  comfort: number;
  total: number;
  fails: Fail[];
  medal: Medal;
};

function clamp01(x: number): number {
  return x < 0 ? 0 : x > 1 ? 1 : x;
}

/** Score a finished attempt. Pure; used by the client now and the server replay later. */
export function scoreStop(s: SimState, station: Station): StopScore {
  const fails: Fail[] = [];
  const offsetM = s.posM - station.markM;
  const offsetCm = Math.round(offsetM * 100);

  // A train still rolling at the runaway limit has overrun by definition.
  if (!s.stopped || s.posM > station.platformEndM) fails.push('overrun');
  else if (-offsetM > SCORE.stopShortFailM) fails.push('short');

  const arrive = s.stopTimeS ?? s.tick * DT;
  const lateS = Math.round((arrive - station.timetableS) * 10) / 10;
  if (lateS > SCORE.lateFailS) fails.push('late');

  const jerk = (s.stopDecel ?? 0) / KMH;
  const stopJerkKmhs = Math.round(jerk * 100) / 100;
  if (s.stopped && jerk >= SCORE.comfortFallKmhs) fails.push('fell');

  const absCm = Math.abs(offsetCm);
  const precision =
    fails.includes('overrun') || fails.includes('short')
      ? 0
      : Math.round(
          100 *
            (1 -
              clamp01(
                (absCm - SCORE.precisionPerfectCm) /
                  (SCORE.precisionZeroCm - SCORE.precisionPerfectCm),
              )),
        );

  const absLate = Math.abs(lateS);
  const punctuality = fails.includes('late')
    ? 0
    : Math.round(
        100 *
          (1 -
            clamp01(
              (absLate - SCORE.punctualPerfectS) / (SCORE.lateFailS - SCORE.punctualPerfectS),
            )),
      );

  const comfort = !s.stopped
    ? 0
    : Math.round(
        100 *
          (1 -
            clamp01(
              (jerk - SCORE.comfortPerfectKmhs) /
                (SCORE.comfortFallKmhs - SCORE.comfortPerfectKmhs),
            )),
      );

  let medal: Medal = null;
  if (fails.length === 0) {
    if (absCm <= SCORE.goldCm && absLate <= SCORE.goldLateS && comfort >= SCORE.goldComfort) {
      medal = 'gold';
    } else if (absCm <= SCORE.silverCm) {
      medal = 'silver';
    }
  }

  return {
    offsetCm,
    lateS,
    stopJerkKmhs,
    precision,
    punctuality,
    comfort,
    total: precision + punctuality + comfort,
    fails,
    medal,
  };
}
