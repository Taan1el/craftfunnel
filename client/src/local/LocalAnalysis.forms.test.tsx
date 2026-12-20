import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { axe } from '../test/axe';
import { emptyWorkspace } from './analysis';
import { LocalAnalysis } from './LocalAnalysis';
import { StorageWriteError } from './storageErrors';

const store = vi.hoisted(() => ({ loadWorkspaceSnapshot: vi.fn(), saveWorkspace: vi.fn() }));
vi.mock('./workspace', () => store);
const importer = vi.hoisted(() => ({ importFile: vi.fn() }));
vi.mock('./importFile', () => importer);

const quota = () => new StorageWriteError(new DOMException('The quota has been exceeded.', 'QuotaExceededError'));

async function ready() {
  const view = render(<LocalAnalysis />);
  await waitFor(() => expect(screen.getByRole('button', { name: 'Import file' })).toBeEnabled());
  return view;
}

beforeEach(() => {
  vi.clearAllMocks();
  document.title = 'CraftFunnel';
  store.loadWorkspaceSnapshot.mockResolvedValue({ data: emptyWorkspace(), revision: 0 });
  store.saveWorkspace.mockResolvedValue(1);
});
afterEach(() => {
  vi.unstubAllGlobals();
  Reflect.deleteProperty(navigator, 'storage');
});

describe('form error summaries', () => {
  it('lists a bad step list, moves focus to the summary, links to the field and keeps the typed text', async () => {
    const { container } = await ready();
    fireEvent.change(screen.getByLabelText('Event names, one per line'), { target: { value: 'only-one-step' } });
    fireEvent.click(screen.getByRole('button', { name: 'Apply steps' }));

    const summary = await screen.findByRole('alert');
    expect(summary).toHaveFocus();
    expect(summary).toHaveTextContent('There is a problem');
    expect(document.title).toBe('Error: CraftFunnel');
    expect(screen.getByLabelText('Event names, one per line')).toHaveValue('only-one-step');
    expect(screen.getByLabelText('Event names, one per line')).toHaveAttribute('aria-invalid', 'true');
    expect((await axe(container)).violations).toEqual([]);

    const section = screen.getByLabelText('Event names, one per line').closest('details')!;
    expect(section.open).toBe(false);
    fireEvent.click(screen.getByRole('link', { name: /Use 2 to 10 distinct, nonempty step names/ }));
    // The steps live in a collapsed section; following the link opens it so the field can take focus.
    expect(section.open).toBe(true);
    expect(screen.getByLabelText('Event names, one per line')).toHaveFocus();
    expect(store.saveWorkspace).not.toHaveBeenCalled();
  });

  it('names every empty experiment count and sample size field, each linked to its input', async () => {
    await ready();
    for (const label of ['A visitors', 'A conversions', 'B visitors', 'B conversions']) fireEvent.change(screen.getByLabelText(label), { target: { value: '' } });
    fireEvent.click(screen.getByRole('button', { name: 'Calculate experiment' }));

    const summary = await screen.findByRole('alert');
    expect(summary).toHaveFocus();
    expect(screen.getAllByRole('link')).toHaveLength(4);
    fireEvent.click(screen.getByRole('link', { name: 'Enter B visitors as a whole number, 0 or more.' }));
    expect(screen.getByLabelText('B visitors')).toHaveFocus();

    fireEvent.change(screen.getByLabelText('Baseline conversion (%)'), { target: { value: '' } });
    fireEvent.click(screen.getByRole('button', { name: 'Calculate sample size' }));
    await waitFor(() => expect(screen.getByRole('link', { name: /Enter the baseline conversion as a percentage/ })).toBeInTheDocument());
    expect(store.saveWorkspace).not.toHaveBeenCalled();
  });

  it('puts the import problem in a summary inside the dialog, focused, linked to the file field', async () => {
    await ready();
    fireEvent.click(screen.getByRole('button', { name: 'Import file' }));
    fireEvent.click(screen.getByRole('button', { name: 'Import and save' }));

    const summary = await screen.findByRole('alert');
    expect(screen.getByRole('dialog')).toContainElement(summary);
    expect(summary).toHaveFocus();
    expect(screen.getByLabelText('Choose file')).toHaveAttribute('aria-invalid', 'true');
    fireEvent.click(screen.getByRole('link', { name: 'Choose a file first.' }));
    expect(screen.getByLabelText('Choose file')).toHaveFocus();
  });
});

describe('storage failures', () => {
  it('keeps imported data on screen, unsaved, and says to export a backup and free space', async () => {
    store.saveWorkspace.mockRejectedValueOnce(quota());
    importer.importFile.mockResolvedValueOnce({ data: [{ user: 'a', event: 'signup', time: 0 }, { user: 'b', event: 'signup', time: 1 }] });
    await ready();
    fireEvent.click(screen.getByRole('button', { name: 'Import file' }));
    fireEvent.change(screen.getByLabelText('Choose file'), { target: { files: [new File(['x'], 'events.csv')] } });
    fireEvent.click(screen.getByRole('button', { name: 'Import and save' }));

    const alert = await screen.findByRole('alert');
    expect(alert).toHaveTextContent('Browser storage is full');
    expect(alert).toHaveTextContent('Export a backup');
    expect(alert).toHaveTextContent('free up space');
    // The two imported events are still shown, and the status says they are not saved.
    fireEvent.keyDown(document, { key: 'Escape' });
    expect(screen.getByText('Events').previousElementSibling).toHaveTextContent('2');
    expect(screen.getByRole('status')).toHaveTextContent('Not saved in this browser');
    expect(screen.getByRole('button', { name: 'Back up workspace' })).toBeInTheDocument();
  });

  it('does not show unsaved data after a conflict from another tab', async () => {
    store.saveWorkspace.mockRejectedValueOnce(new Error('Workspace changed in another tab. Reload before making more changes.'));
    await ready();
    fireEvent.change(screen.getByLabelText('Event names, one per line'), { target: { value: 'enter\nleave' } });
    fireEvent.click(screen.getByRole('button', { name: 'Apply steps' }));
    await screen.findByText('Workspace changed in another tab. Reload before making more changes.');
    expect(screen.queryByRole('columnheader', { name: 'leave' })).not.toBeInTheDocument();
  });
});

describe('persistent storage', () => {
  const stub = (persist: () => Promise<boolean>, persisted = vi.fn(async () => false)) => Object.defineProperty(navigator, 'storage', { value: { persist: vi.fn(persist), persisted }, configurable: true });
  const applySteps = async () => {
    fireEvent.change(screen.getByLabelText('Event names, one per line'), { target: { value: 'enter\nleave' } });
    fireEvent.click(screen.getByRole('button', { name: 'Apply steps' }));
    await waitFor(() => expect(screen.getByRole('status')).toHaveTextContent('Saved in this browser'));
  };

  it('asks once after the first save and says plainly that it was granted', async () => {
    stub(async () => true);
    await ready(); await applySteps();
    await waitFor(() => expect(screen.getByRole('status')).toHaveTextContent('Persistent storage is on'));
    await applySteps();
    expect((navigator.storage.persist as ReturnType<typeof vi.fn>)).toHaveBeenCalledTimes(1);
  });

  it('says when the browser refused', async () => {
    stub(async () => false);
    await ready(); await applySteps();
    await waitFor(() => expect(screen.getByRole('status')).toHaveTextContent('Persistent storage was not granted'));
  });

  it('says nothing when the browser has no such feature', async () => {
    await ready(); await applySteps();
    expect(screen.getByRole('status')).not.toHaveTextContent('Persistent storage');
  });
});

describe('focus after a save', () => {
  it('returns focus to the Clear workspace button once the workspace has been cleared, never to the page body', async () => {
    // A browser drops focus to the body when the focused button becomes disabled. jsdom keeps it, so model the
    // browser: once a focused element is disabled, activeElement reads as the body until something calls focus().
    const realActive = Object.getOwnPropertyDescriptor(Document.prototype, 'activeElement')!.get!;
    let dropped = false;
    Object.defineProperty(document, 'activeElement', { configurable: true, get() { return dropped ? document.body : realActive.call(document); } });
    const realFocus = HTMLElement.prototype.focus;
    vi.spyOn(HTMLElement.prototype, 'focus').mockImplementation(function (this: HTMLElement, ...args) { dropped = false; return realFocus.apply(this, args); });
    const watcher = new MutationObserver((records) => records.forEach((record) => {
      const element = record.target as HTMLElement;
      if (element.hasAttribute('disabled') && realActive.call(document) === element) dropped = true;
    }));
    watcher.observe(document.body, { attributes: true, subtree: true, attributeFilter: ['disabled'] });
    try {
      vi.spyOn(window, 'confirm').mockReturnValue(true);
      // A save that takes a moment, as a real one does, so the button is disabled long enough to lose focus.
      store.saveWorkspace.mockImplementationOnce(() => new Promise((resolve) => setTimeout(() => resolve(1), 30)));
      await ready();

      const clear = screen.getByRole('button', { name: 'Clear workspace' });
      clear.focus();
      fireEvent.click(clear);

      await waitFor(() => expect(store.saveWorkspace).toHaveBeenCalledTimes(1));
      await waitFor(() => expect(clear).toBeEnabled());
      expect(document.activeElement).not.toBe(document.body);
      expect(clear).toHaveFocus();
    } finally {
      watcher.disconnect();
      Reflect.deleteProperty(document, 'activeElement');
    }
  });
});
