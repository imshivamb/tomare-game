import { describe, expect, it } from 'vitest';
import { addStamp, earnsStamp, emptyStampBook } from './stamps';

describe('eki stamps', () => {
  it('GREAT or better earns the stamp', () => {
    expect(earnsStamp('PERFECT')).toBe(true);
    expect(earnsStamp('GREAT')).toBe(true);
    expect(earnsStamp('GOOD')).toBe(false);
    expect(earnsStamp('MISS')).toBe(false);
  });

  it('first stamp is new, repeats count up and keep the best tier', () => {
    let r = addStamp(emptyStampBook(), 'harajuku', 'GREAT');
    expect(r).toMatchObject({ earned: true, isNew: true });
    r = addStamp(r.book, 'harajuku', 'PERFECT');
    expect(r).toMatchObject({ earned: true, isNew: false });
    r = addStamp(r.book, 'harajuku', 'GREAT');
    expect(r.book.stamps.harajuku).toEqual({ count: 3, best: 'PERFECT' });
  });

  it('a GOOD leaves the book untouched', () => {
    const book = emptyStampBook();
    const r = addStamp(book, 'yoyogi', 'GOOD');
    expect(r).toMatchObject({ earned: false, isNew: false });
    expect(r.book).toBe(book);
  });
});
