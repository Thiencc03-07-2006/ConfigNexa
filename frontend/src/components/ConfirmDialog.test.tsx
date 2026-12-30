import { cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { ConfirmDialog } from './ConfirmDialog';

function openDialog(title: string, reactStrictMode = false, initiallyBusy = false) {
  const onCancel = vi.fn();
  const onConfirm = vi.fn();
  const view = (open: boolean, busy = false) => (
    <ConfirmDialog
      open={open}
      title={title}
      description="Confirm action."
      busy={busy}
      onConfirm={onConfirm}
      onCancel={onCancel}
    />
  );
  const { rerender, unmount } = render(view(true, initiallyBusy), { reactStrictMode });
  const dialog = screen.getByRole('dialog', { name: title });
  return {
    dialog,
    cancel: within(dialog).getByRole('button', { name: 'Cancel' }),
    confirm: within(dialog).getByRole('button', { name: 'Confirm' }),
    onCancel,
    onConfirm,
    setBusy: (busy: boolean) => rerender(view(true, busy)),
    close: () => rerender(view(false)),
    unmount,
  };
}

// Keep the upper component mounted while the lower dialogs mount in the same commit
// that opens it. StrictMode then replays only the newly mounted effects.
function renderStack(reactStrictMode = true) {
  const cancellations: string[] = [];
  const focused: EventTarget[] = [];
  const dialog = (title: string, open = true, busy = false) => (
    <ConfirmDialog
      title={title}
      description="Confirm action."
      open={open}
      busy={busy}
      onCancel={() => cancellations.push(title)}
      onConfirm={vi.fn()}
    />
  );
  type State = { lower?: boolean; middle?: boolean; upper?: boolean; busy?: boolean };
  const view = ({ lower, middle, upper = false, busy }: State) => (
    <div onFocusCapture={(event) => focused.push(event.target)}>
      <button>Open</button>
      {lower && dialog('Lower')}
      {middle && dialog('Middle')}
      {dialog('Upper', upper, busy)}
    </div>
  );
  const { rerender } = render(view({}), { reactStrictMode });
  const opener = screen.getByRole('button', { name: 'Open' });
  opener.focus();
  return {
    opener,
    cancellations,
    focused,
    update(state: State) {
      focused.length = 0;
      rerender(view(state));
    },
  };
}

describe('ConfirmDialog', () => {
  afterEach(() => {
    cleanup();
  });

  it('does not render when closed', () => {
    render(
      <ConfirmDialog
        open={false}
        title="Delete variable"
        description="This action cannot be undone."
        onConfirm={vi.fn()}
        onCancel={vi.fn()}
      />,
    );

    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
  });

  it('moves focus into the dialog on open and restores focus to trigger on close', () => {
    const onCancel = vi.fn();
    const { rerender } = render(
      <>
        <button type="button">Open dialog</button>
        <ConfirmDialog
          open={false}
          title="Delete variable"
          description="Confirm deletion."
          onConfirm={vi.fn()}
          onCancel={onCancel}
        />
      </>,
    );

    const trigger = screen.getByRole('button', { name: 'Open dialog' });
    trigger.focus();
    expect(document.activeElement).toBe(trigger);

    rerender(
      <>
        <button type="button">Open dialog</button>
        <ConfirmDialog
          open={true}
          title="Delete variable"
          description="Confirm deletion."
          onConfirm={vi.fn()}
          onCancel={onCancel}
        />
      </>,
    );

    const cancelButton = screen.getByRole('button', { name: 'Cancel' });
    expect(document.activeElement).toBe(cancelButton);

    rerender(
      <>
        <button type="button">Open dialog</button>
        <ConfirmDialog
          open={false}
          title="Delete variable"
          description="Confirm deletion."
          onConfirm={vi.fn()}
          onCancel={onCancel}
        />
      </>,
    );

    expect(document.activeElement).toBe(trigger);
  });

  it('traps Tab and Shift+Tab within dialog controls', () => {
    render(
      <>
        <button type="button">Outside button</button>
        <ConfirmDialog
          open={true}
          title="Overwrite local .env"
          description="Existing local values will be replaced."
          confirmLabel="Overwrite"
          cancelLabel="Keep local"
          tone="danger"
          onConfirm={vi.fn()}
          onCancel={vi.fn()}
        />
      </>,
    );

    const cancelBtn = screen.getByRole('button', { name: 'Keep local' });
    const confirmBtn = screen.getByRole('button', { name: 'Overwrite' });

    expect(document.activeElement).toBe(cancelBtn);

    // Shift+Tab from first control wraps to last control
    fireEvent.keyDown(document, { key: 'Tab', shiftKey: true });
    expect(document.activeElement).toBe(confirmBtn);

    // Tab from last control wraps to first control
    fireEvent.keyDown(document, { key: 'Tab' });
    expect(document.activeElement).toBe(cancelBtn);
  });

  it('invokes confirm/cancel actions, backdrop click, and respects busy state', () => {
    const onConfirm = vi.fn();
    const onCancel = vi.fn();
    const { rerender } = render(
      <ConfirmDialog
        open={true}
        title="Rollback secret"
        description="Create a new version from v2?"
        onConfirm={onConfirm}
        onCancel={onCancel}
      />,
    );

    fireEvent.click(screen.getByRole('button', { name: 'Confirm' }));
    expect(onConfirm).toHaveBeenCalledTimes(1);

    fireEvent.click(screen.getByTestId('confirm-dialog-backdrop'));
    expect(onCancel).toHaveBeenCalledTimes(1);

    fireEvent.keyDown(document, { key: 'Escape' });
    expect(onCancel).toHaveBeenCalledTimes(2);

    rerender(
      <ConfirmDialog
        open={true}
        title="Rollback secret"
        description="Create a new version from v2?"
        busy={true}
        onConfirm={onConfirm}
        onCancel={onCancel}
      />,
    );

    fireEvent.keyDown(document, { key: 'Escape' });
    fireEvent.click(screen.getByTestId('confirm-dialog-backdrop'));
    expect(onCancel).toHaveBeenCalledTimes(2);
    expect(screen.getByRole('button', { name: 'Confirm' })).toBeDisabled();
    expect(screen.getByRole('button', { name: 'Cancel' })).toBeDisabled();
  });

  it('only closes the topmost dialog on Escape when multiple dialogs are open', () => {
    const onCancelFirst = vi.fn();
    const onCancelSecond = vi.fn();

    render(
      <>
        <ConfirmDialog
          open={true}
          title="First dialog"
          description="Background modal"
          onConfirm={vi.fn()}
          onCancel={onCancelFirst}
        />
        <ConfirmDialog
          open={true}
          title="Second dialog"
          description="Topmost modal"
          onConfirm={vi.fn()}
          onCancel={onCancelSecond}
        />
      </>,
    );

    fireEvent.keyDown(document, { key: 'Escape' });
    expect(onCancelSecond).toHaveBeenCalledTimes(1);
    expect(onCancelFirst).not.toHaveBeenCalled();
  });

  it('traps Tab and Shift+Tab on the dialog container when busy disables all buttons', () => {
    const { rerender } = render(
      <>
        <button type="button">Outside button</button>
        <ConfirmDialog
          open={true}
          title="Applying change"
          description="Please wait."
          busy={false}
          onConfirm={vi.fn()}
          onCancel={vi.fn()}
        />
      </>,
    );

    const cancelBtn = screen.getByRole('button', { name: 'Cancel' });
    expect(document.activeElement).toBe(cancelBtn);

    rerender(
      <>
        <button type="button">Outside button</button>
        <ConfirmDialog
          open={true}
          title="Applying change"
          description="Please wait."
          busy={true}
          onConfirm={vi.fn()}
          onCancel={vi.fn()}
        />
      </>,
    );

    const dialog = screen.getByRole('dialog', { name: 'Applying change' });
    expect(screen.getByRole('button', { name: 'Cancel' })).toBeDisabled();
    expect(screen.getByRole('button', { name: 'Confirm' })).toBeDisabled();

    fireEvent.keyDown(document, { key: 'Tab' });
    expect(document.activeElement).toBe(dialog);

    fireEvent.keyDown(document, { key: 'Tab', shiftKey: true });
    expect(document.activeElement).toBe(dialog);
  });

  it('focuses dialog container when opened directly in busy state with no enabled buttons', () => {
    render(
      <ConfirmDialog
        open={true}
        title="Busy on open"
        description="No enabled controls."
        busy={true}
        onConfirm={vi.fn()}
        onCancel={vi.fn()}
      />,
    );

    const dialog = screen.getByRole('dialog', { name: 'Busy on open' });
    expect(document.activeElement).toBe(dialog);
  });

  it.each([
    { action: 'close', strict: false },
    { action: 'close', strict: true },
    { action: 'unmount', strict: true },
  ] as const)('keeps upper focus on lower $action (StrictMode=$strict)', ({ action, strict }) => {
    const { getByRole } = render(<button>Open</button>);
    const opener = getByRole('button');
    opener.focus();
    const lower = openDialog('Lower', strict);
    const upper = openDialog('Upper', strict);
    upper.confirm.focus();
    expect(upper.confirm).toHaveFocus();

    // A later effect could conceal a transient focus escape during cleanup.
    const escaped = vi.fn();
    opener.addEventListener('focus', escaped);
    lower[action]();
    expect.soft(upper.confirm).toHaveFocus();
    expect.soft(escaped).not.toHaveBeenCalled();

    fireEvent.keyDown(document, { key: 'Tab' });
    expect(upper.cancel).toHaveFocus();
    upper.close();
    expect(opener).toHaveFocus();
  });

  it('restores the invoking control and opener across repeated StrictMode cycles', () => {
    const { getByRole } = render(<button>Open</button>);
    const opener = getByRole('button');
    opener.focus();
    for (let cycle = 0; cycle < 2; cycle++) {
      const lower = openDialog('Lower', true);
      lower.confirm.focus();
      const upper = openDialog('Upper', true);
      expect(upper.cancel).toHaveFocus();
      fireEvent.keyDown(document, { key: 'Escape' });
      expect(upper.onCancel).toHaveBeenCalledTimes(1);
      expect(lower.onCancel).not.toHaveBeenCalled();
      upper.unmount();
      expect(lower.confirm).toHaveFocus();
      fireEvent.click(lower.confirm);
      expect(lower.onConfirm).toHaveBeenCalledTimes(1);
      fireEvent.keyDown(document, { key: 'Escape' });
      lower.close();
      expect(opener).toHaveFocus();
      fireEvent.keyDown(document, { key: 'Escape' });
      expect(upper.onCancel).toHaveBeenCalledTimes(1);
      expect(lower.onCancel).toHaveBeenCalledTimes(1);
    }
  });

  it('restores to the remaining busy dialog when its invoking button is disabled', () => {
    const lower = openDialog('Lower');
    const upper = openDialog('Upper');
    lower.setBusy(true);
    expect(upper.cancel).toHaveFocus();
    expect(lower.cancel).toBeDisabled();
    upper.close();
    expect(lower.dialog).toHaveFocus();
  });

  it.each([
    { key: 'Shift+Tab', shiftKey: true },
    { key: 'Tab', shiftKey: false },
  ])('contains $key from the container after busy becomes ready', ({ shiftKey }) => {
    const lower = openDialog('Lower');
    const upper = openDialog('Upper', true, true);
    expect(upper.dialog).toHaveFocus();
    fireEvent.keyDown(document, { key: 'Escape' });
    expect(upper.onCancel).not.toHaveBeenCalled();
    expect(lower.onCancel).not.toHaveBeenCalled();

    upper.setBusy(false);
    expect(upper.cancel).toBeEnabled();
    expect(upper.confirm).toBeEnabled();
    const allowed = fireEvent.keyDown(document, { key: 'Tab', shiftKey });
    expect.soft(shiftKey ? upper.confirm : upper.cancel).toHaveFocus();
    expect(allowed).toBe(false);
    fireEvent.keyDown(document, { key: 'Tab', shiftKey: !shiftKey });
    expect(shiftKey ? upper.cancel : upper.confirm).toHaveFocus();
  });

  it.each([false, true])('keeps mixed activation keyboard ownership (StrictMode=%s)', (strict) => {
    const stack = renderStack(strict);
    stack.update({ lower: true, upper: true });
    const upper = screen.getByRole('dialog', { name: 'Upper' });
    const cancel = within(upper).getByRole('button', { name: 'Cancel' });
    const confirm = within(upper).getByRole('button', { name: 'Confirm' });
    expect(cancel).toHaveFocus();

    fireEvent.keyDown(cancel, { key: 'Escape' });
    expect.soft(stack.cancellations).toEqual(['Upper']);
    expect(fireEvent.keyDown(cancel, { key: 'Tab', shiftKey: true })).toBe(false);
    expect.soft(confirm).toHaveFocus();
    confirm.focus();
    expect(fireEvent.keyDown(confirm, { key: 'Tab' })).toBe(false);
    expect.soft(cancel).toHaveFocus();
    expect(upper.contains(document.activeElement)).toBe(true);
  });

  it('ignores Escape when the upper dialog is busy during partial replay', () => {
    const stack = renderStack();
    stack.update({ lower: true, upper: true, busy: true });
    const upper = screen.getByRole('dialog', { name: 'Upper' });
    expect(upper).toHaveFocus();
    fireEvent.keyDown(upper, { key: 'Escape' });
    expect(stack.cancellations).toEqual([]);
  });

  it('keeps upper focus through lower unmount and restores the opener after partial replay', () => {
    const stack = renderStack();
    stack.update({ lower: true, upper: true });
    const upper = within(screen.getByRole('dialog', { name: 'Upper' }));
    const confirm = upper.getByRole('button', { name: 'Confirm' });
    confirm.focus();
    expect(confirm).toHaveFocus();
    stack.update({ upper: true });
    expect.soft(confirm).toHaveFocus();
    expect.soft(stack.focused).toEqual([]);
    stack.update({});
    expect(stack.opener).toHaveFocus();
  });

  it('restores the lower dialog then the opener across repeated mixed activations', () => {
    const stack = renderStack();
    for (let cycle = 0; cycle < 2; cycle++) {
      stack.update({ lower: true, upper: true });
      stack.update({ lower: true });
      const lower = within(screen.getByRole('dialog', { name: 'Lower' }));
      expect(lower.getByRole('button', { name: 'Cancel' })).toHaveFocus();
      fireEvent.keyDown(document, { key: 'Escape' });
      stack.update({});
      expect(stack.opener).toHaveFocus();
      fireEvent.keyDown(document, { key: 'Escape' });
    }
    expect(stack.cancellations).toEqual(['Lower', 'Lower']);
  });

  it('preserves the order of two replayed dialogs below an existing upper dialog', () => {
    const stack = renderStack();
    stack.update({ lower: true, middle: true, upper: true });
    fireEvent.keyDown(document, { key: 'Escape' });
    stack.update({ lower: true, middle: true });
    const middle = within(screen.getByRole('dialog', { name: 'Middle' }));
    expect.soft(middle.getByRole('button', { name: 'Cancel' })).toHaveFocus();
    fireEvent.keyDown(document, { key: 'Escape' });
    expect(stack.cancellations).toEqual(['Upper', 'Middle']);
  });

  it('focuses the first control only once during single-dialog StrictMode replay', () => {
    const stack = renderStack();
    stack.update({ lower: true });
    const cancel = screen.getByRole('button', { name: 'Cancel' });
    expect(cancel).toHaveFocus();
    expect(stack.focused).toEqual([cancel]);
    stack.update({});
    expect(stack.focused).toEqual([stack.opener]);
  });
});
