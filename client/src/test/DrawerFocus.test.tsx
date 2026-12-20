import { useState } from 'react';
import { describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { CustomerDrawer } from '../components/CustomerDrawer';
import type { Customer } from '../../../shared/types';

vi.mock('../services/index.js', () => ({ api: { getCustomerTimeline: vi.fn().mockResolvedValue({ events: [], allocations: [], ledger: [] }) } }));

const customer: Customer = { id: 'cus_1', name: 'Test Customer', email: 'test@example.test', status: 'active', mrr_cents: 0, created_at: '2025-01-01T00:00:00.000Z' };

function DrawerOpener() {
  const [selected, setSelected] = useState<Customer | null>(null);
  return (
    <>
      <button type="button" onClick={() => setSelected(customer)}>Open profile</button>
      <CustomerDrawer customer={selected} onClose={() => setSelected(null)} />
    </>
  );
}

describe('customer drawer focus', () => {
  it('moves focus into the drawer, and back to the control that opened it on Escape or Close', async () => {
    render(<DrawerOpener />);
    const opener = screen.getByRole('button', { name: 'Open profile' });

    opener.focus();
    fireEvent.click(opener);
    const close = await screen.findByRole('button', { name: 'Close customer profile' });
    expect(close).toHaveFocus();

    fireEvent.keyDown(document, { key: 'Escape' });
    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument());
    expect(opener).toHaveFocus();

    fireEvent.click(opener);
    fireEvent.click(await screen.findByRole('button', { name: 'Close customer profile' }));
    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument());
    expect(document.activeElement).not.toBe(document.body);
    expect(opener).toHaveFocus();
  });
});
