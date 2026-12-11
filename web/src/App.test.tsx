import '@testing-library/jest-dom/vitest';
import { render, screen, fireEvent } from '@testing-library/react';
import { describe, expect, it, beforeEach } from 'vitest';
import App from './App';

describe('PulseRelay App', () => {
  beforeEach(() => {
    localStorage.clear();
  });

  it('renders login screen and allows switching to tenant registration', () => {
    render(<App />);

    expect(screen.getByText('PulseRelay')).toBeInTheDocument();
    expect(screen.getByText(/Multi-tenant notification orchestrator/i)).toBeInTheDocument();

    fireEvent.click(screen.getAllByRole('button', { name: /Create tenant/i })[0]);
    expect(screen.getByPlaceholderText('Acme Corp')).toBeInTheDocument();
  });
});
