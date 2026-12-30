import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { Profiler } from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { SecretValueCell } from './SecretValueCell';

describe('SecretValueCell', () => {
  afterEach(() => {
    cleanup();
  });

  it('masks secret value by default and keeps plaintext out of DOM until revealed', () => {
    render(<SecretValueCell variableKey="DATABASE_PASSWORD" value="super-secret-value-123" />);

    expect(screen.getByText('••••••••')).toBeInTheDocument();
    expect(screen.queryByText('super-secret-value-123')).not.toBeInTheDocument();
    expect(
      screen.getByRole('button', { name: 'Reveal DATABASE_PASSWORD' }),
    ).toHaveAttribute('aria-pressed', 'false');
  });

  it('reveals and re-hides secret value on explicit toggle clicks', () => {
    const onRevealChange = vi.fn();
    render(
      <SecretValueCell
        variableKey="API_TOKEN"
        value="tok_test_example"
        onRevealChange={onRevealChange}
      />,
    );

    fireEvent.click(screen.getByRole('button', { name: 'Reveal API_TOKEN' }));

    expect(screen.getByText('tok_test_example')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Hide API_TOKEN' })).toHaveAttribute(
      'aria-pressed',
      'true',
    );
    expect(onRevealChange).toHaveBeenLastCalledWith(true);

    fireEvent.click(screen.getByRole('button', { name: 'Hide API_TOKEN' }));

    expect(screen.queryByText('tok_test_example')).not.toBeInTheDocument();
    expect(screen.getByText('••••••••')).toBeInTheDocument();
    expect(onRevealChange).toHaveBeenLastCalledWith(false);
  });

  it('immediately masks when variableKey changes while revealed', () => {
    const { rerender } = render(
      <SecretValueCell variableKey="DEV_KEY" value="dev-secret-1" />,
    );

    fireEvent.click(screen.getByRole('button', { name: 'Reveal DEV_KEY' }));
    expect(screen.getByText('dev-secret-1')).toBeInTheDocument();

    rerender(<SecretValueCell variableKey="PROD_KEY" value="prod-secret-2" />);

    expect(screen.queryByText('prod-secret-2')).not.toBeInTheDocument();
    expect(screen.getByText('••••••••')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Reveal PROD_KEY' })).toHaveAttribute(
      'aria-pressed',
      'false',
    );
  });

  it('immediately masks when value changes while revealed', () => {
    const { rerender } = render(
      <SecretValueCell variableKey="API_KEY" value="old-secret-v1" />,
    );

    fireEvent.click(screen.getByRole('button', { name: 'Reveal API_KEY' }));
    expect(screen.getByText('old-secret-v1')).toBeInTheDocument();

    rerender(<SecretValueCell variableKey="API_KEY" value="new-secret-v2" />);

    expect(screen.queryByText('new-secret-v2')).not.toBeInTheDocument();
    expect(screen.getByText('••••••••')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Reveal API_KEY' })).toHaveAttribute(
      'aria-pressed',
      'false',
    );
  });

  // Moving the old separator between the two strings used to preserve the React key.
  const left = { variableKey: 'SYN', value: 'part\0val:tail' };
  const right = { variableKey: 'SYN\0val:part', value: 'tail' };

  it.each([
    { scenario: 'separator collision', from: left, to: right, strict: false },
    { scenario: 'reverse collision in StrictMode', from: right, to: left, strict: true },
    { scenario: 'key only', from: left, to: { ...left, variableKey: 'NEXT' }, strict: true },
    { scenario: 'value only', from: left, to: { ...left, value: 'next' }, strict: true },
    {
      scenario: 'collision with an empty string',
      from: { ...left, value: 'part\0val:' },
      to: { ...right, value: '' },
      strict: false,
    },
    {
      scenario: 'collision with null',
      from: { ...left, value: 'part\0null' },
      to: { ...right, value: null },
      strict: true,
    },
  ])('resets reveal and copy on the first commit for $scenario', ({ from, to, strict }) => {
    const onRevealChange = vi.fn();
    const onCopy = vi.fn();
    const container = document.body.appendChild(document.createElement('div'));
    // Observe every commit before passive effects can hide a transient disclosure.
    const snapshot = () => ({
      hasCode: container.querySelector('code') !== null,
      showsNext: !!to.value && container.textContent!.includes(to.value),
      pressed: container.querySelector('button')?.getAttribute('aria-pressed'),
      announced: !!container.querySelector('[role="status"]')?.textContent,
    });
    const commits: ReturnType<typeof snapshot>[] = [];
    const cell = (identity: typeof from | typeof to) => (
      <Profiler id="cell" onRender={() => commits.push(snapshot())}>
        <SecretValueCell {...identity} onRevealChange={onRevealChange} onCopy={onCopy} />
      </Profiler>
    );
    const { rerender, unmount } = render(cell(from), { container, reactStrictMode: strict });
    fireEvent.click(screen.getByRole('button', { name: 'Reveal ' + from.variableKey }));
    fireEvent.click(screen.getByRole('button', { name: 'Copy ' + from.variableKey }));
    expect(snapshot()).toMatchObject({ hasCode: true, pressed: 'true', announced: true });

    commits.length = 0;
    rerender(cell(to));
    expect(commits.length).toBeGreaterThan(0);
    for (const commit of commits) {
      expect(commit).toEqual({ hasCode: false, showsNext: false, pressed: 'false', announced: false });
    }
    const toggle = screen.getByRole('button', { name: 'Reveal ' + to.variableKey });
    const copy = screen.getByRole('button', { name: 'Copy ' + to.variableKey });
    expect(copy).toHaveTextContent('Copy');
    expect(screen.getByRole('status')).toBeEmptyDOMElement();
    expect(onRevealChange.mock.calls).toEqual([[true]]);
    expect(onCopy).toHaveBeenCalledTimes(1);
    if (to.value === null) {
      expect(screen.getByText('Not set')).toBeVisible();
      expect(toggle).toBeDisabled();
      expect(copy).toBeDisabled();
    } else {
      expect(screen.getByLabelText(to.variableKey + ' hidden')).toHaveTextContent('••••••••');
      fireEvent.click(toggle);
      expect(container.querySelector('code')?.textContent === to.value).toBe(true);
      fireEvent.click(screen.getByRole('button', { name: 'Hide ' + to.variableKey }));
      fireEvent.click(copy);
      expect(onCopy.mock.calls[1]?.[0] === to.value).toBe(true);
    }
    unmount();
    expect(onRevealChange.mock.calls).toEqual(to.value === null ? [[true]] : [[true], [true], [false]]);
  });

  it('preserves reveal and copy for unchanged identity across callback changes', () => {
    const { rerender } = render(<SecretValueCell {...left} onCopy={vi.fn()} />);
    fireEvent.click(screen.getByRole('button', { name: 'Reveal SYN' }));
    fireEvent.click(screen.getByRole('button', { name: 'Copy SYN' }));
    const onRevealChange = vi.fn();
    rerender(<SecretValueCell {...left} onCopy={vi.fn()} onRevealChange={onRevealChange} />);
    expect(screen.getByRole('button', { name: 'Hide SYN' })).toHaveAttribute('aria-pressed', 'true');
    expect(screen.getByText('Copied')).toBeVisible();
    expect(screen.getByRole('status')).toHaveTextContent('Copied SYN');
    expect(onRevealChange).not.toHaveBeenCalled();
  });

  it('distinguishes null from an empty value with the same key', () => {
    const onCopy = vi.fn();
    const cell = (value: string | null) => <SecretValueCell variableKey="SYN" value={value} onCopy={onCopy} />;
    const { rerender } = render(cell(null));
    rerender(cell(''));
    expect(screen.getByLabelText('SYN hidden')).toHaveTextContent('••••••••');
    fireEvent.click(screen.getByRole('button', { name: 'Reveal SYN' }));
    fireEvent.click(screen.getByRole('button', { name: 'Copy SYN' }));
    expect(onCopy).toHaveBeenCalledWith('');
    expect(screen.getByRole('button', { name: 'Hide SYN' })).toHaveAttribute('aria-pressed', 'true');
    rerender(cell(null));
    expect(screen.getByText('Not set')).toBeVisible();
    expect(screen.getByRole('button', { name: 'Reveal SYN' })).toBeDisabled();
    expect(screen.getByRole('status')).toBeEmptyDOMElement();
  });

  it('invokes synchronous onCopy only when Copy is clicked and announces status', () => {
    const onCopy = vi.fn();
    render(
      <SecretValueCell variableKey="JWT_SIGNING_HINT" value="sample-value" onCopy={onCopy} />,
    );

    expect(onCopy).not.toHaveBeenCalled();

    fireEvent.click(screen.getByRole('button', { name: 'Copy JWT_SIGNING_HINT' }));

    expect(onCopy).toHaveBeenCalledTimes(1);
    expect(onCopy).toHaveBeenCalledWith('sample-value');
    expect(screen.getByText('Copied')).toBeInTheDocument();
    expect(screen.getByRole('status')).toHaveTextContent('Copied JWT_SIGNING_HINT');
  });

  it('handles async onCopy resolution and announces completion', async () => {
    const onCopy = vi.fn().mockResolvedValue(undefined);
    render(<SecretValueCell variableKey="ASYNC_KEY" value="async-secret" onCopy={onCopy} />);

    fireEvent.click(screen.getByRole('button', { name: 'Copy ASYNC_KEY' }));

    await waitFor(() => {
      expect(screen.getByText('Copied')).toBeInTheDocument();
    });
    expect(screen.getByRole('status')).toHaveTextContent('Copied ASYNC_KEY');
  });

  it('handles async onCopy rejection without unhandled rejection or Copied state', async () => {
    const onCopy = vi.fn().mockRejectedValue(new Error('Clipboard permission denied'));
    render(<SecretValueCell variableKey="DENIED_KEY" value="secret-val" onCopy={onCopy} />);

    fireEvent.click(screen.getByRole('button', { name: 'Copy DENIED_KEY' }));

    await waitFor(() => {
      expect(onCopy).toHaveBeenCalledTimes(1);
    });
    expect(screen.queryByText('Copied')).not.toBeInTheDocument();
    expect(screen.getByRole('status')).toHaveTextContent('');
  });

  it('omits Copy button when onCopy is not provided', () => {
    render(<SecretValueCell variableKey="READONLY_KEY" value="val" />);

    expect(screen.queryByRole('button', { name: /Copy/i })).not.toBeInTheDocument();
  });

  it('renders unset indicator and disables actions when value is null', () => {
    const onCopy = vi.fn();
    render(<SecretValueCell variableKey="OPTIONAL_KEY" value={null} onCopy={onCopy} />);

    expect(screen.getByText('Not set')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Reveal OPTIONAL_KEY' })).toBeDisabled();
    expect(screen.getByRole('button', { name: 'Copy OPTIONAL_KEY' })).toBeDisabled();
  });
});
