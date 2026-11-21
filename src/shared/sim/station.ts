/**
 * Station geometry for one approach. Positions are metres along the track, measured at the
 * judged door (lead car, door centre x=102). The run starts with that door at 0.
 * Numbers are tuned for fun, not copied from the real line.
 */
export type Station = {
  id: string;
  name: string;
  nameJa: string;
  /** Speed at the start of the approach, km/h. */
  startSpeedKmh: number;
  /** Where the judged door should stop. */
  markM: number;
  /** Platform start (rear end) and end (front end). Door past the end = overrun. */
  platformStartM: number;
  platformEndM: number;
  /** Timetabled arrival, seconds after the approach starts. */
  timetableS: number;
};

export const STAGE1_STATION: Station = {
  id: 'shibuya',
  name: 'Shibuya',
  nameJa: '渋谷',
  startSpeedKmh: 70,
  markM: 350,
  platformStartM: 350 - 72,
  platformEndM: 350 + 8,
  timetableS: 34,
};
