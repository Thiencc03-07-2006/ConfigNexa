import { cleanup, render, screen, waitFor } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { App } from './App';

describe('ConfigNexa foundation page', () => {
  afterEach(() => {
    cleanup();
    vi.unstubAllGlobals();
  });

  it('shows loading state while fetching health from /actuator/health', () => {
    vi.stubGlobal(
      'fetch',
      vi.fn(() => new Promise<Response>(() => {})),
    );

    render(<App />);

    expect(screen.getByRole('heading', { name: 'ConfigNexa' })).toBeInTheDocument();
    expect(screen.getByText(/checking/i)).toBeInTheDocument();
  });

  it('displays UP when /actuator/health returns HTTP 200 and status UP', async () => {
    const fetchMock = vi.fn().mockResolvedValue(
      new Response(JSON.stringify({ status: 'UP' }), {
        status: 200,
        headers: { 'Content-Type': 'application/json' },
      }),
    );
    vi.stubGlobal('fetch', fetchMock);

    render(<App />);

    await waitFor(() => {
      expect(screen.getByText('UP')).toBeInTheDocument();
    });
    expect(fetchMock).toHaveBeenCalledWith(
      '/actuator/health',
      expect.objectContaining({
        method: 'GET',
        cache: 'no-store',
      }),
    );
  });

  it('displays error state and never fakes UP when API responds with HTTP 503', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn().mockResolvedValue(
        new Response(JSON.stringify({ status: 'DOWN' }), {
          status: 503,
          headers: { 'Content-Type': 'application/json' },
        }),
      ),
    );

    render(<App />);

    await waitFor(() => {
      expect(screen.getByText('DOWN')).toBeInTheDocument();
    });
    expect(screen.queryByText('UP')).not.toBeInTheDocument();
  });

  it('displays unreachable error state when network request fails', async () => {
    vi.stubGlobal('fetch', vi.fn().mockRejectedValue(new TypeError('Failed to fetch')));

    render(<App />);

    await waitFor(() => {
      expect(screen.getByText('UNAVAILABLE')).toBeInTheDocument();
    });
    expect(screen.queryByText('UP')).not.toBeInTheDocument();
  });

  it('rejects malformed payload without valid status field', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn().mockResolvedValue(
        new Response(JSON.stringify({ unexpected: true }), {
          status: 200,
          headers: { 'Content-Type': 'application/json' },
        }),
      ),
    );

    render(<App />);

    await waitFor(() => {
      expect(screen.getByText('UNAVAILABLE')).toBeInTheDocument();
    });
    expect(screen.queryByText('UP')).not.toBeInTheDocument();
  });
});
