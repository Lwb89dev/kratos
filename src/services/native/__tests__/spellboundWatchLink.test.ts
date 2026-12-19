import { mapActivityToWatchSportCode } from '../SpellboundWatchLinkService';

describe('SpellboundWatchLinkService helpers', () => {
  it('maps all 10 Kratos sports and RUNSTR aliases to SpellboundOS SDK API-2 sport codes', () => {
    expect(mapActivityToWatchSportCode('running')).toBe(1);
    expect(mapActivityToWatchSportCode('marathon')).toBe(2);
    expect(mapActivityToWatchSportCode('trail_running')).toBe(3);
    expect(mapActivityToWatchSportCode('cycling')).toBe(4);
    expect(mapActivityToWatchSportCode('gravel')).toBe(5);
    expect(mapActivityToWatchSportCode('mtb')).toBe(6);
    expect(mapActivityToWatchSportCode('hiking')).toBe(7);
    expect(mapActivityToWatchSportCode('walking')).toBe(8);
    expect(mapActivityToWatchSportCode('nordic_skiing')).toBe(9);
    expect(mapActivityToWatchSportCode('ski_touring')).toBe(10);
    expect(mapActivityToWatchSportCode('skialp')).toBe(10);
    expect(mapActivityToWatchSportCode('unknown_activity')).toBe(0);
  });
});
