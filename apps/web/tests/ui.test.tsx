import { describe, expect, it } from 'vitest';
import { render, screen } from '@testing-library/react';
import { Badge, Empty, ErrorAlert, Info, PageHeader, Stat } from '../components/ui';

describe('shared UI components', () => {
  it('renders a human-readable status badge with a tone class', () => {
    const { container } = render(<Badge value="under_review" />);
    expect(screen.getByText('under review')).toBeInTheDocument();
    expect(container.querySelector('.badge')).toHaveClass('badge-amber');
  });

  it('renders a page header with subtitle and actions', () => {
    render(
      <PageHeader title="Claims" subtitle="Manage claims" actions={<button type="button">New claim</button>} />,
    );
    expect(screen.getByRole('heading', { name: 'Claims' })).toBeInTheDocument();
    expect(screen.getByText('Manage claims')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'New claim' })).toBeInTheDocument();
  });

  it('renders statistics, information and empty states', () => {
    render(<Stat label="Open claims" value="12" hint="3 urgent" />);
    expect(screen.getByText('Open claims')).toBeInTheDocument();
    expect(screen.getByText('12')).toBeInTheDocument();
    expect(screen.getByText('3 urgent')).toBeInTheDocument();

    render(<Info>Read-only analytics</Info>);
    expect(screen.getByText('Read-only analytics')).toBeInTheDocument();

    render(<Empty title="No settlements" detail="Nothing to pay" />);
    expect(screen.getByText('No settlements')).toBeInTheDocument();
    expect(screen.getByText('Nothing to pay')).toBeInTheDocument();
  });

  it('renders error messages without throwing on unknown values', () => {
    const { rerender } = render(<ErrorAlert error={new Error('Network unavailable')} />);
    expect(screen.getByText('Network unavailable')).toBeInTheDocument();
    rerender(<ErrorAlert error={null} />);
    expect(screen.queryByText('Network unavailable')).not.toBeInTheDocument();
  });
});
