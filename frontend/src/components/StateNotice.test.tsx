import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { StateNotice } from './StateNotice';

describe('StateNotice', () => {
  afterEach(() => {
    cleanup();
  });

  it('renders loading state with status role', () => {
    render(
      <StateNotice
        variant="loading"
        title="Loading variables"
        description="Fetching encrypted metadata."
      />,
    );

    const notice = screen.getByRole('status');
    expect(notice).toHaveTextContent('Loading variables');
    expect(notice).toHaveTextContent('Fetching encrypted metadata.');
  });

  it('renders empty state with optional action button', () => {
    const onAction = vi.fn();
    render(
      <StateNotice
        variant="empty"
        title="No variables yet"
        description="Import a .env file or add your first key."
        actionLabel="Add variable"
        onAction={onAction}
      />,
    );

    expect(screen.getByRole('status')).toHaveTextContent('No variables yet');
    fireEvent.click(screen.getByRole('button', { name: 'Add variable' }));
    expect(onAction).toHaveBeenCalledTimes(1);
  });

  it('renders error state with alert role and retry trigger', () => {
    const onAction = vi.fn();
    render(
      <StateNotice
        variant="error"
        title="Failed to load environment"
        description="Check network connectivity and try again."
        actionLabel="Retry"
        onAction={onAction}
      />,
    );

    const alert = screen.getByRole('alert');
    expect(alert).toHaveTextContent('Failed to load environment');
    fireEvent.click(screen.getByRole('button', { name: 'Retry' }));
    expect(onAction).toHaveBeenCalledTimes(1);
  });

  it('does not render action button when callback is omitted', () => {
    render(<StateNotice variant="empty" title="Empty" actionLabel="Unused" />);

    expect(screen.queryByRole('button')).not.toBeInTheDocument();
  });
});
