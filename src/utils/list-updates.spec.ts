import { countItemsAddedSince, isItemAddedSince } from './list-updates';

describe('list-updates utilities', () => {
  const lastViewed = '2026-12-10T12:00:00.000Z';

  describe('isItemAddedSince', () => {
    it('returns false when item, addedAt, or lastViewed is missing or invalid', () => {
      expect(isItemAddedSince(null, lastViewed)).toBeFalse();
      expect(isItemAddedSince(undefined, lastViewed)).toBeFalse();
      expect(isItemAddedSince({}, lastViewed)).toBeFalse();
      expect(
        isItemAddedSince({ addedAt: '2026-12-11T12:00:00.000Z' }, null),
      ).toBeFalse();
      expect(
        isItemAddedSince({ addedAt: '2026-12-11T12:00:00.000Z' }, undefined),
      ).toBeFalse();
      expect(isItemAddedSince({ addedAt: 'not-a-date' }, lastViewed)).toBeFalse();
      expect(
        isItemAddedSince({ addedAt: '2026-12-11T12:00:00.000Z' }, 'bad-date'),
      ).toBeFalse();
    });

    it('returns false when addedAt equals or precedes lastViewed', () => {
      expect(isItemAddedSince({ addedAt: lastViewed }, lastViewed)).toBeFalse();
      expect(
        isItemAddedSince({ addedAt: '2026-12-09T12:00:00.000Z' }, lastViewed),
      ).toBeFalse();
    });

    it('returns true when addedAt is strictly after lastViewed', () => {
      expect(
        isItemAddedSince({ addedAt: '2026-12-10T12:00:00.001Z' }, lastViewed),
      ).toBeTrue();
    });
  });

  describe('countItemsAddedSince', () => {
    it('returns 0 when items or lastViewed are missing or invalid', () => {
      expect(countItemsAddedSince(null, lastViewed)).toBe(0);
      expect(countItemsAddedSince([], lastViewed)).toBe(0);
      expect(
        countItemsAddedSince([{ addedAt: '2026-12-11T00:00:00.000Z' }], null),
      ).toBe(0);
      expect(
        countItemsAddedSince(
          [{ addedAt: '2026-12-11T00:00:00.000Z' }],
          'invalid',
        ),
      ).toBe(0);
    });

    it('counts only items strictly newer than lastViewed and ignores legacy items without addedAt', () => {
      const items = [
        {}, // legacy item without addedAt
        { addedAt: '2026-12-08T10:00:00.000Z' }, // older
        { addedAt: lastViewed }, // equal
        { addedAt: 'not-a-date' }, // invalid
        { addedAt: '2026-12-10T12:00:01.000Z' }, // newer
        { addedAt: '2026-12-12T08:00:00.000Z' }, // newer
      ];

      expect(countItemsAddedSince(items, lastViewed)).toBe(2);
    });
  });
});
