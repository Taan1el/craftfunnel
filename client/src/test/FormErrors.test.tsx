import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { WebhookSimulator } from '../components/WebhookSimulator';
import { api } from '../services/index.js';
import type { Customer } from '../../../shared/types';
import { axe } from './axe';

vi.mock('../services/index.js', () => ({ api: { simulateWebhook: vi.fn() } }));

const customer: Customer = { id: 'cus_1', name: 'Test Customer', email: 'test@example.test', status: 'active', mrr_cents: 0, created_at: '2025-01-01T00:00:00.000Z' };

describe('webhook form errors', () => {
  beforeEach(() => { document.title = 'CraftFunnel'; vi.clearAllMocks(); });
  afterEach(() => { document.title = 'CraftFunnel'; });

  it('shows a summary that takes focus, links to the field, keeps what was typed and marks the page title', async () => {
    const { container } = render(<WebhookSimulator customers={[customer]} onReconciliationComplete={() => {}} />);
    fireEvent.change(screen.getByLabelText('Stripe event id'), { target: { value: 'evt_kept_value' } });
    fireEvent.change(screen.getByLabelText(/Amount \(EUR\)/i), { target: { value: '' } });
    fireEvent.click(screen.getByRole('button', { name: /Fire Stripe Webhook/i }));

    const summary = await screen.findByRole('alert');
    expect(summary).toHaveFocus();
    expect(summary).toHaveTextContent('There is a problem');
    expect(document.title).toBe('Error: CraftFunnel');
    expect(screen.getByLabelText(/Amount \(EUR\)/i)).toHaveAttribute('aria-invalid', 'true');
    expect(screen.getByLabelText('Stripe event id')).toHaveValue('evt_kept_value');
    expect((await axe(container)).violations).toEqual([]);

    fireEvent.click(screen.getByRole('link', { name: /Amount must be a positive number\. Enter an amount above 0/ }));
    expect(screen.getByLabelText(/Amount \(EUR\)/i)).toHaveFocus();
    expect(api.simulateWebhook).not.toHaveBeenCalled();
  });

  it.each([
    ['0', 'Amount must be a positive number'],
    ['6000', 'Amount must be 5000 or less'],
    ['99.5', 'Amount must be a whole number of euros'],
  ])('explains what is wrong with an amount of %s and how to fix it', async (value, message) => {
    render(<WebhookSimulator customers={[customer]} onReconciliationComplete={() => {}} />);
    fireEvent.change(screen.getByLabelText(/Amount \(EUR\)/i), { target: { value } });
    fireEvent.click(screen.getByRole('button', { name: /Fire Stripe Webhook/i }));
    expect(await screen.findByRole('link', { name: new RegExp(message) })).toBeInTheDocument();
    expect(api.simulateWebhook).not.toHaveBeenCalled();
  });

  it('removes the summary and restores the title once the form is valid', async () => {
    vi.mocked(api.simulateWebhook).mockResolvedValue({ success: true, eventId: 'evt_1', reconciled: true, duplicate: false, ledger: { id: 'ledger-123', status: 'settled' } });
    render(<WebhookSimulator customers={[customer]} onReconciliationComplete={() => {}} />);
    fireEvent.change(screen.getByLabelText(/Amount \(EUR\)/i), { target: { value: '' } });
    fireEvent.click(screen.getByRole('button', { name: /Fire Stripe Webhook/i }));
    await screen.findByRole('alert');

    fireEvent.change(screen.getByLabelText(/Amount \(EUR\)/i), { target: { value: '25' } });
    fireEvent.click(screen.getByRole('button', { name: /Fire Stripe Webhook/i }));
    await waitFor(() => expect(screen.queryByRole('alert')).not.toBeInTheDocument());
    expect(document.title).toBe('CraftFunnel');
    expect(api.simulateWebhook).toHaveBeenCalledTimes(1);
  });
});
