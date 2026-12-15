import { buildRun1301 } from '../run1301';

describe('Kratos Multi-Sport Kind 1301 Builder', () => {
  it('builds cycling kind 1301 tags with Kratos client, avg_speed, max_speed, D+ and D-', () => {
    const result = buildRun1301(
      {
        id: 'kratos_cycling_1',
        userId: 'npub1test',
        type: 'cycling',
        source: 'gps_tracker',
        distance: 52400,
        duration: 6000,
        elevationGain: 940,
        elevationLoss: 920,
        speed: 31.4,
        maxSpeed: 62.5,
        startTime: '2026-12-15T07:00:00Z',
        endTime: '2026-12-15T08:40:00Z',
        syncedAt: '2026-12-15T08:40:00Z',
      },
      '2.0.0'
    );

    expect(result.tags).toContainEqual(['exercise', 'cycling']);
    expect(result.tags).toContainEqual(['t', 'Cycling']);
    expect(result.tags).toContainEqual(['client', 'Kratos', '2.0.0']);
    expect(result.tags).toContainEqual(['avg_speed', '31.4', 'km/h']);
    expect(result.tags).toContainEqual(['max_speed', '62.5', 'km/h']);
    expect(result.tags).toContainEqual(['elevation_gain', '940', 'm']);
    expect(result.tags).toContainEqual(['elevation_loss', '920', 'm']);
  });

  it('builds trail_running and ski_touring events without collapsing to running', () => {
    const trail = buildRun1301(
      {
        id: 'kratos_trail_1',
        userId: 'npub1test',
        type: 'trail_running',
        source: 'gps_tracker',
        distance: 18500,
        duration: 6600,
        elevationGain: 1120,
        elevationLoss: 1100,
        startTime: '2026-12-15T07:00:00Z',
        endTime: '2026-12-15T08:50:00Z',
        syncedAt: '2026-12-15T08:50:00Z',
      },
      '2.0.0'
    );
    expect(trail.tags).toContainEqual(['exercise', 'trail_running']);
    expect(trail.tags).toContainEqual(['t', 'TrailRunning']);

    const skialp = buildRun1301(
      {
        id: 'kratos_skialp_1',
        userId: 'npub1test',
        type: 'ski_touring',
        source: 'spellboundos',
        distance: 12000,
        duration: 9000,
        elevationGain: 1350,
        startTime: '2026-12-15T07:00:00Z',
        endTime: '2026-12-15T09:30:00Z',
        syncedAt: '2026-12-15T09:30:00Z',
      },
      '2.0.0'
    );
    expect(skialp.tags).toContainEqual(['exercise', 'ski_touring']);
    expect(skialp.tags).toContainEqual(['source', 'spellboundos']);
  });
});
