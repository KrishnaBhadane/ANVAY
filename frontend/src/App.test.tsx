import '@testing-library/jest-dom/vitest';
import { cleanup, render, screen } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { afterEach, describe, expect, it, vi, beforeEach } from 'vitest';
import { SystemStatusCard } from './components/SystemStatusCard';
import { LiveStatsCard } from './components/LiveStatsCard';
import { BenchmarksPage } from './features/benchmarks/BenchmarksPage';
import { App } from './App';

afterEach(() => {
  cleanup();
});

beforeEach(() => {
  vi.stubGlobal(
    'fetch',
    vi.fn(async (input: RequestInfo | URL) => {
      const url = typeof input === 'string' ? input : input.toString();
      if (url.includes('/api/v1/benchmarks')) {
        return new Response(JSON.stringify([]), { status: 200 });
      }
      if (url.includes('/api/v1/scenarios')) {
        return new Response(JSON.stringify([]), { status: 200 });
      }
      if (url.includes('/api/v1/capabilities')) {
        return new Response(
          JSON.stringify({
            evaluated_at_ms: Date.now(),
            sources: [],
            capabilities: [],
            transitions: [],
          }),
          { status: 200 }
        );
      }
      if (url.includes('/api/v1/advisories')) {
        return new Response(
          JSON.stringify({
            recipient_id: 'recipient-B',
            network_connected: true,
            evaluated_at_ms: Date.now(),
            primary_advisory: {
              advisory_id: 'adv-1',
              event_id: 'ev-1',
              recipient_scope: 'recipient-B',
              state: 'MONITORING',
              severity: 'neutral',
              message: 'Monitoring active.',
              issued_at_ms: Date.now(),
              expires_at_ms: Date.now() + 60000,
              source_mode: 'SIMULATION',
              evidence_kind: 'NONE',
              evidence_ids: [],
              reason_codes: ['NO_ACTIVE_HAZARD'],
              revision: 1,
              policy_version: 'anvay-policy-v1.0.0',
              stale_cleared: false,
            },
            delivered: [],
            suppressed: [],
            cache_state: 'FRESH',
          }),
          { status: 200 }
        );
      }
      if (url.includes('/api/mobility/state')) {
        return new Response(JSON.stringify({}), { status: 503 });
      }
      return new Response(JSON.stringify({ status: 'ok' }), { status: 200 });
    })
  );
});

describe('ANVAY frontend invariants & routes', () => {
  it('SystemStatusCard removes conflicting green Safe state during URGENT_CONFLICT', () => {
    render(
      <SystemStatusCard
        trafficStatus="Normal"
        laneStatus="Clear"
        connected={true}
        connectivityStatus="Connected"
        advisoryState="URGENT_CONFLICT"
      />
    );
    expect(screen.getByText('Urgent Conflict')).toBeInTheDocument();
    expect(screen.queryByText(/^Safe$/)).not.toBeInTheDocument();
  });

  it('LiveStatsCard displays em-dash when metrics are unmeasured', () => {
    render(
      <LiveStatsCard
        roadMode="simulation"
        trackedCount={null}
        trafficDensity={null}
        avgSpeed={null}
        incidentsToday={0}
      />
    );
    const dashes = screen.getAllByText('—');
    expect(dashes.length).toBeGreaterThanOrEqual(2);
    expect(screen.getByText('No valid track speed')).toBeInTheDocument();
  });

  it('BenchmarksPage shows explicit Not run state before evaluation', async () => {
    render(<BenchmarksPage />);
    expect(await screen.findByText('Not run')).toBeInTheDocument();
  });

  it('renders ANVAY branding without blocking modal and shows SIMULATION badge', () => {
    render(
      <MemoryRouter initialEntries={['/app/drive']}>
        <App />
      </MemoryRouter>
    );
    expect(screen.getAllByAltText(/ANVAY/i).length).toBeGreaterThan(0);
    expect(screen.getAllByText(/SIMULATION/i).length).toBeGreaterThan(0);
  });
});
