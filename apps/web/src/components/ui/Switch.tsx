// Accessible toggle switch primitive styled with semantic hover and disabled contrast tokens.
export interface SwitchProps {
  checked: boolean;
  onChange: (checked: boolean) => void;
  label?: string;
  ariaLabel?: string;
  disabled?: boolean;
}

export function Switch({ checked, onChange, label, ariaLabel, disabled = false }: SwitchProps) {
  return (
    <label className={`inline-flex items-center gap-2.5 min-h-[32px] select-none ${disabled ? 'cursor-not-allowed' : 'cursor-pointer'}`}>
      {label && (
        <span className={`text-xs font-medium ${disabled ? 'text-disabled-text' : 'text-text-secondary'}`}>
          {label}
        </span>
      )}
      <button
        type="button"
        role="switch"
        aria-checked={checked}
        aria-label={ariaLabel}
        disabled={disabled}
        onClick={() => onChange(!checked)}
        className={`relative inline-flex items-center h-6 w-11 shrink-0 rounded-full border border-transparent transition-colors cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring disabled:bg-disabled-bg disabled:border-disabled-border disabled:cursor-not-allowed ${
          checked ? 'bg-primary hover:bg-primary-hover' : 'bg-border-strong hover:bg-text-muted'
        }`}
      >
        <span
          className={`pointer-events-none inline-block h-5 w-5 transform rounded-full bg-switch-thumb shadow-sm transition-transform ${
            checked ? 'translate-x-5' : 'translate-x-0.5'
          }`}
        />
      </button>
    </label>
  );
}
