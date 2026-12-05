import { beforeEach, describe, expect, it, vi } from 'vitest';
import { act, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { axe } from '../test/axe';
import { emptyWorkspace, parseImport, type ImportKind, type ImportOptions } from './analysis';
import { LocalAnalysis } from './LocalAnalysis';
const store = vi.hoisted(() => ({ loadWorkspaceSnapshot: vi.fn(), saveWorkspace: vi.fn() }));
vi.mock('./workspace', () => store);
const importer = vi.hoisted(() => ({ importFile: vi.fn() }));
vi.mock('./importFile', () => importer);
describe('local analysis screens', () => {
  beforeEach(() => { vi.clearAllMocks(); store.loadWorkspaceSnapshot.mockResolvedValue({ data: emptyWorkspace(), revision: 0 }); store.saveWorkspace.mockResolvedValue(1); });
  it('has accessible funnel, experiments, billing and import dialog', async () => {
    const { container } = render(<LocalAnalysis />);
    await waitFor(() => expect(screen.getByRole('button', { name: 'Import file' })).toBeEnabled());
    expect((await axe(container)).violations).toEqual([]);
    fireEvent.click(screen.getByRole('button', { name: 'Billing' })); expect((await axe(container)).violations).toEqual([]);
    const opener = screen.getByRole('button', { name: 'Import file' }); fireEvent.click(opener);
    expect(screen.getByRole('dialog')).toBeInTheDocument(); expect((await axe(container)).violations).toEqual([]);
    fireEvent.click(screen.getByRole('button', { name: 'Import and save' })); expect(screen.getByRole('alert')).toHaveTextContent('Choose a file'); expect(store.saveWorkspace).not.toHaveBeenCalled();
    fireEvent.keyDown(document, { key: 'Escape' }); expect(screen.queryByRole('dialog')).not.toBeInTheDocument(); expect(opener).toHaveFocus();
  });
  it('keeps focus inside while parsing and restores keyboard navigation after failure', async () => {
    let rejectImport!: (error: Error) => void;
    importer.importFile.mockImplementationOnce(() => new Promise((_, reject) => { rejectImport = reject; }));
    render(<LocalAnalysis />);
    const opener = screen.getByRole('button', { name: 'Import file' });
    await waitFor(() => expect(opener).toBeEnabled()); fireEvent.click(opener);
    fireEvent.change(screen.getByLabelText('Choose file'), { target: { files: [new File(['{}'], 'synthetic.json')] } });
    fireEvent.click(screen.getByRole('button', { name: 'Import and save' }));
    const dialog = screen.getByRole('dialog');
    expect(screen.getByRole('button', { name: 'Cancel' })).toBeDisabled();
    const tab = new KeyboardEvent('keydown', { key: 'Tab', bubbles: true, cancelable: true });
    fireEvent(document, tab); expect(tab.defaultPrevented).toBe(true); expect(dialog).toHaveFocus();
    fireEvent.keyDown(document, { key: 'Tab', shiftKey: true }); expect(dialog).toHaveFocus();
    fireEvent.keyDown(document, { key: 'Escape' }); expect(dialog).toBeInTheDocument();
    await act(async () => rejectImport(new Error('synthetic.json: invalid data')));
    expect(screen.getByRole('alert')).toHaveTextContent('synthetic.json: invalid data');
    fireEvent.keyDown(document, { key: 'Tab', shiftKey: true }); expect(screen.getByRole('button', { name: 'Cancel' })).toHaveFocus();
    opener.focus(); fireEvent.keyDown(document, { key: 'Tab' }); expect(screen.getByLabelText('File type')).toHaveFocus();
    fireEvent.keyDown(document, { key: 'Escape' }); expect(screen.queryByRole('dialog')).not.toBeInTheDocument(); expect(opener).toHaveFocus();
    expect(store.saveWorkspace).not.toHaveBeenCalled();
  });
  it('does not change displayed data when storage rejects a save', async () => {
    store.saveWorkspace.mockRejectedValueOnce(new Error('Workspace changed in another tab.'));
    render(<LocalAnalysis />); await waitFor(() => expect(screen.getByRole('button', { name: 'Apply steps' })).toBeEnabled());
    fireEvent.change(screen.getByLabelText('Event names, one per line'), { target: { value: 'enter\nleave' } }); fireEvent.click(screen.getByRole('button', { name: 'Apply steps' }));
    await screen.findByText('Workspace changed in another tab.'); expect(screen.getByRole('columnheader', { name: 'signup' })).toBeInTheDocument(); expect(screen.queryByRole('columnheader', { name: 'leave' })).not.toBeInTheDocument();
  });
  const openImport = async () => {
    const { container } = render(<LocalAnalysis />);
    const opener = screen.getByRole('button', { name: 'Import file' });
    await waitFor(() => expect(opener).toBeEnabled()); fireEvent.click(opener);
    return Object.assign(opener, { container });
  };
  const chooseBackup = () => { fireEvent.change(screen.getByLabelText('File type'), { target: { value: 'backup' } }); fireEvent.change(screen.getByLabelText('Choose file'), { target: { files: [new File(['{}'], 'backup.json')] } }); fireEvent.click(screen.getByRole('button', { name: 'Import and save' })); };
  const backup = () => ({ ...emptyWorkspace(), events: [{ user: 'a', event: 'visit', time: 0 }, { user: 'a', event: 'signup', time: 1 }], payments: [{ id: 'p', amount: '1', currency: 'USD', row: 2 }] });
  it('asks before a backup replaces the workspace, naming what is replaced, and keeps focus in the dialog', async () => {
    store.loadWorkspaceSnapshot.mockResolvedValue({ data: { ...emptyWorkspace(), events: [{ user: 'x', event: 'visit', time: 5 }] }, revision: 3 });
    importer.importFile.mockResolvedValueOnce({ data: backup() });
    const opener = await openImport(); chooseBackup();
    const keep = await screen.findByRole('button', { name: 'Keep current workspace' });
    expect(screen.getByRole('heading', { name: 'Replace the whole workspace?' })).toBeInTheDocument();
    expect(screen.getByRole('dialog')).toHaveTextContent('replaces everything saved in this browser: 1 event, 0 payment rows, 0 order rows');
    expect(screen.getByRole('dialog')).toHaveTextContent('The backup holds 2 events, 1 payment row, and 0 order rows');
    expect(store.saveWorkspace).not.toHaveBeenCalled(); expect(keep).toHaveFocus(); expect((await axe(opener.container)).violations).toEqual([]);
    fireEvent.keyDown(document, { key: 'Tab', shiftKey: true }); expect(screen.getByRole('button', { name: 'Replace workspace' })).toHaveFocus();
    fireEvent.click(keep); expect(screen.queryByRole('dialog')).not.toBeInTheDocument(); expect(opener).toHaveFocus(); expect(store.saveWorkspace).not.toHaveBeenCalled();
  });
  it('replaces the workspace only after the confirmation', async () => {
    importer.importFile.mockResolvedValueOnce({ data: backup() });
    await openImport(); chooseBackup();
    fireEvent.click(await screen.findByRole('button', { name: 'Replace workspace' }));
    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument());
    expect(store.saveWorkspace).toHaveBeenCalledTimes(1); expect(store.saveWorkspace.mock.calls[0][0].events).toHaveLength(2);
    expect(screen.getByRole('status')).toHaveTextContent('Workspace replaced from the backup');
  });
  it('does not ask for a dataset import and shows the skipped-row report', async () => {
    importer.importFile.mockResolvedValueOnce({ data: [{ user: 'a', event: 'visit', time: 0 }], report: { imported: 1, skipped: 2, reasons: ['Line 3: timestamp "x" is not an accepted format or not a real date.', 'Line 9: user_id and event must contain 1 to 500 characters.'] } });
    await openImport(); fireEvent.change(screen.getByLabelText('Choose file'), { target: { files: [new File(['x'], 'events.csv')] } }); fireEvent.click(screen.getByRole('button', { name: 'Import and save' }));
    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument());
    expect(screen.queryByText('Replace the whole workspace?')).not.toBeInTheDocument(); expect(store.saveWorkspace).toHaveBeenCalledTimes(1);
    expect(screen.getByRole('status')).toHaveTextContent('Imported 1 row, skipped 2.'); expect(screen.getByRole('status')).toHaveTextContent('Line 9: user_id and event');
  });
  it('imports a semicolon payments file with decimal commas and reports it', async () => {
    const csv = 'id;Amount;Currency\nch_1;12,50;eur\nch_2;-3,5;eur\n';
    // jsdom files cannot be read as text, so the mocked reader hands the same CSV to the real parser with the dialog's options.
    importer.importFile.mockImplementationOnce(async (_file: File, kind: ImportKind, options: ImportOptions) => parseImport(csv, kind, options));
    await openImport(); fireEvent.change(screen.getByLabelText('File type'), { target: { value: 'payments' } });
    expect(screen.getByRole('dialog')).toHaveTextContent('Semicolon and tab files may use a decimal comma (12,50)');
    fireEvent.change(screen.getByLabelText('Choose file'), { target: { files: [new File([csv], 'payments.csv')] } });
    fireEvent.click(screen.getByRole('button', { name: 'Import and save' }));
    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument());
    expect(store.saveWorkspace.mock.calls[0][0].payments.map((row: { amount: string }) => row.amount)).toEqual(['12.5', '-3.5']);
    expect(screen.getByRole('status')).toHaveTextContent('Detected a semicolon-delimited file.'); expect(screen.getByRole('status')).toHaveTextContent('Read amounts with a decimal comma');
  });
  it('shows the day-resolution note only for date-only timestamps', async () => {
    store.loadWorkspaceSnapshot.mockResolvedValue({ data: { ...emptyWorkspace(), events: [{ user: 'a', event: 'visit', time: 86_400_000 }, { user: 'a', event: 'signup', time: 86_400_000 }] }, revision: 0 });
    const first = render(<LocalAnalysis />); expect(await screen.findByText('Timestamps have day resolution; same-day steps are ordered by row.')).toBeInTheDocument();
    first.unmount();
    store.loadWorkspaceSnapshot.mockResolvedValue({ data: { ...emptyWorkspace(), events: [{ user: 'a', event: 'visit', time: 86_400_001 }] }, revision: 0 });
    render(<LocalAnalysis />); await waitFor(() => expect(screen.getByRole('button', { name: 'Import file' })).toBeEnabled());
    expect(screen.queryByText(/day resolution/)).not.toBeInTheDocument();
  });
  it('prints very small p-values with a floor and offers the case option on billing', async () => {
    store.loadWorkspaceSnapshot.mockResolvedValue({ data: { ...emptyWorkspace(), experiment: [100000, 1000, 100000, 1500] }, revision: 0 });
    render(<LocalAnalysis />); expect(await screen.findByText(/p < 0\.0001/)).toBeInTheDocument(); expect(screen.queryByText(/p = 0\.0000/)).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Billing' })); expect(screen.getByLabelText('Match IDs ignoring upper and lower case')).toBeChecked();
  });
  it('keeps a tiny nonzero experiment difference visible', async () => {
    store.loadWorkspaceSnapshot.mockResolvedValue({ data: { ...emptyWorkspace(), experiment: [100000, 10000, 100000, 10001] }, revision: 0 });
    render(<LocalAnalysis />);
    expect(await screen.findByText(/Difference 0\.001 percentage points/)).toBeInTheDocument();
    expect(screen.queryByText(/Difference 0\.00 percentage points/)).not.toBeInTheDocument();
  });
  it('explains both sides of the significance threshold', async () => {
    store.loadWorkspaceSnapshot.mockResolvedValueOnce({ data: { ...emptyWorkspace(), experiment: [1000, 100, 1000, 150] }, revision: 0 });
    const view = render(<LocalAnalysis />);
    expect(await screen.findByText(/The observed difference meets the 5% significance threshold/)).toBeInTheDocument();
    view.unmount();
    store.loadWorkspaceSnapshot.mockResolvedValueOnce({ data: { ...emptyWorkspace(), experiment: [1000, 100, 1000, 101] }, revision: 0 });
    render(<LocalAnalysis />);
    expect(await screen.findByText(/The observed difference does not meet the 5% significance threshold/)).toBeInTheDocument();
  });
  it('keeps a tiny nonzero conversion rate visible', async () => {
    store.loadWorkspaceSnapshot.mockResolvedValue({ data: { ...emptyWorkspace(), experiment: [100000, 1, 100000, 2] }, revision: 0 });
    render(<LocalAnalysis />);
    expect(await screen.findByText(/A 0\.001% · B 0\.002%/)).toBeInTheDocument();
    expect(screen.getByText('Current counts: A 1 conversion and 99,999 nonconversions; B 2 conversions and 99,998 nonconversions.')).toBeInTheDocument();
    expect(screen.getByText('Still needed among new visitors: A 9 conversions and 0 nonconversions; B 8 conversions and 0 nonconversions.')).toBeInTheDocument();
    expect(screen.getByText('These counts are a minimum check for this calculation, not a stopping target. Current rates alone cannot identify a winner.')).toBeInTheDocument();
    expect(screen.queryByText(/z =/)).not.toBeInTheDocument();
  });
  it('shows remaining nonconversions for nearly all-converting variants', async () => {
    store.loadWorkspaceSnapshot.mockResolvedValue({ data: { ...emptyWorkspace(), experiment: [20, 19, 20, 18] }, revision: 0 });
    render(<LocalAnalysis />);
    expect(await screen.findByText('Still needed among new visitors: A 0 conversions and 9 nonconversions; B 0 conversions and 8 nonconversions.')).toBeInTheDocument();
  });
  it('lists one-sided IDs that net to zero apart from discrepancies', async () => {
    const payments = [{ id: 'ch_1', amount: '20', currency: 'USD', row: 2 }, { id: 'ch_1', amount: '-20', currency: 'USD', row: 3 }, { id: 'ch_2', amount: '5', currency: 'USD', row: 4 }];
    store.loadWorkspaceSnapshot.mockResolvedValue({ data: { ...emptyWorkspace(), payments }, revision: 0 });
    const { container } = render(<LocalAnalysis />); await waitFor(() => expect(screen.getByRole('button', { name: 'Import file' })).toBeEnabled());
    fireEvent.click(screen.getByRole('button', { name: 'Billing' }));
    expect(screen.getByText(/1 ID appears in one file only/)).toBeInTheDocument();
    const zero = screen.getByRole('region', { name: 'One-sided IDs that net to zero' }); expect(zero).toHaveAttribute('tabindex', '0');
    expect(zero).toHaveTextContent('no order, net zero'); expect(zero).toHaveTextContent('ch_1'); expect(zero).toHaveTextContent('0 USD (2 rows)'); expect(zero).not.toHaveTextContent('ch_2');
    const issues = screen.getByRole('region', { name: 'Payment discrepancies' }); expect(issues).toHaveTextContent('missing order'); expect(issues).not.toHaveTextContent('ch_1');
    expect(screen.getByRole('option', { name: 'Zero-net IDs CSV' })).toBeInTheDocument();
    expect((await axe(container)).violations).toEqual([]);
  });
});
