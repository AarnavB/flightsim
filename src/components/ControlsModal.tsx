import React, { useEffect } from 'react';
import { Keyboard, X } from 'lucide-react';

interface ControlsModalProps {
  open: boolean;
  onClose: () => void;
}

const CONTROL_GROUPS = [
  {
    title: 'Primary flight controls',
    rows: [
      ['W / ↑', 'Elevator — pitch nose up'],
      ['S / ↓', 'Elevator — pitch nose down'],
      ['A / ←', 'Aileron — roll left'],
      ['D / →', 'Aileron — roll right'],
      ['Q / Z', 'Rudder — yaw left'],
      ['E / X', 'Rudder — yaw right'],
    ],
  },
  {
    title: 'Power and aircraft systems',
    rows: [
      ['Shift / PageUp', 'Increase throttle'],
      ['Ctrl / PageDown', 'Decrease throttle'],
      ['Space', 'Wheel brakes'],
      ['P', 'Parking brake'],
      ['G', 'Landing gear up / down'],
      ['F', 'Cycle flaps'],
      ['K', 'Spoilers on / off'],
      ['B', 'Battery on / off'],
      ['I', 'Engine on / off'],
    ],
  },
  {
    title: 'View and simulation',
    rows: [
      ['C', 'Cycle cockpit / chase / orbit / tower camera'],
      ['V', 'Enable / disable mouse yoke'],
      ['H', 'Open this controls guide'],
      ['Esc', 'Pause / resume simulation'],
      ['Mouse drag', 'Look around cockpit or orbit camera'],
      ['Mouse wheel', 'Zoom in / out in orbit camera'],
    ],
  },
];

export const ControlsModal: React.FC<ControlsModalProps> = ({ open, onClose }) => {
  useEffect(() => {
    if (!open) return;
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.code === 'Escape') {
        event.preventDefault();
        event.stopImmediatePropagation();
        onClose();
        return;
      }
      // Prevent the simulator from reacting to flight keys while this guide is open.
      event.stopImmediatePropagation();
    };
    window.addEventListener('keydown', handleKeyDown, true);
    return () => window.removeEventListener('keydown', handleKeyDown, true);
  }, [open, onClose]);

  if (!open) return null;

  return (
    <div
      className="controls-modal-backdrop"
      role="presentation"
      onMouseDown={(event) => {
        if (event.target === event.currentTarget) onClose();
      }}
    >
      <section className="controls-modal" role="dialog" aria-modal="true" aria-labelledby="controls-modal-title">
        <header className="controls-modal-header">
          <div>
            <span className="controls-modal-eyebrow"><Keyboard size={14} /> FLIGHT DECK REFERENCE</span>
            <h2 id="controls-modal-title">Controls & keyboard</h2>
            <p>Each primary control acts on its own aircraft axis. Aileron, elevator and rudder are not interchangeable.</p>
          </div>
          <button type="button" className="controls-modal-close" onClick={onClose} aria-label="Close controls guide">
            <X size={19} />
          </button>
        </header>

        <div className="controls-modal-grid">
          {CONTROL_GROUPS.map((group) => (
            <section className="controls-modal-group" key={group.title}>
              <h3>{group.title}</h3>
              <div className="controls-modal-rows">
                {group.rows.map(([keys, description]) => (
                  <div className="controls-modal-row" key={keys}>
                    <kbd>{keys}</kbd>
                    <span>{description}</span>
                  </div>
                ))}
              </div>
            </section>
          ))}
        </div>

        <div className="controls-modal-note">
          <strong>Mouse yoke:</strong> enable with <kbd>V</kbd>, then move the pointer over the simulator view to command elevator and aileron. Rudder remains on the keyboard.
        </div>

        <footer className="controls-modal-footer">
          <span>OPEN ANYTIME WITH <kbd>H</kbd></span>
          <button type="button" onClick={onClose}>RETURN TO FLIGHT</button>
        </footer>
      </section>
    </div>
  );
};
