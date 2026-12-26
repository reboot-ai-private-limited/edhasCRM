import { describe, expect, it } from 'vitest';
import { placesText, type DayPlaces } from './placeDay.js';

const day: DayPlaces = { fromPlaceId: 'g', toPlaceId: 's', fromPlaceName: 'Gangtok', toPlaceName: 'Siliguri', workAt: 'FROM', returnDay: true };

describe('a day’s places in words', () => {
  it('names both ends, the place worked at and the return day', () => {
    expect(placesText(day)).toBe('Gangtok → Siliguri · Working at Gangtok · Return day: Yes');
    expect(placesText({ ...day, workAt: null, returnDay: null })).toBe('Gangtok → Siliguri · Working at Siliguri');
  });
  it('is just the name for a day at one place', () => {
    expect(placesText({ ...day, toPlaceId: 'g', toPlaceName: 'Gangtok' })).toBe('Gangtok');
  });
});
