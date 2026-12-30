// A volume knob. Drag it up or down, scroll on it, or use the arrow keys. Double-click puts it back.
const TURN = 270; // degrees between its two ends

function createKnob({ label, value, reset, text = (now) => `${Math.round(now * 100)}`, onInput, onChange }) {
  const knob = document.createElement('div');
  knob.className = 'knob';
  knob.tabIndex = 0;
  knob.setAttribute('role', 'slider');
  knob.setAttribute('aria-valuemin', 0);
  knob.setAttribute('aria-valuemax', 100);
  knob.innerHTML = `<svg viewBox="0 0 40 40" aria-hidden="true">
    <circle class="track" cx="20" cy="20" r="17.5" pathLength="360" stroke-dasharray="${TURN} 360" transform="rotate(135 20 20)"/>
    <circle class="value" cx="20" cy="20" r="17.5" pathLength="360" transform="rotate(135 20 20)"/>
    <circle class="cap" cx="20" cy="20" r="13"/><path class="notch" d="M20 9.5v5"/></svg><output></output>`;
  const [arc, notch, output] = ['.value', '.notch', 'output'].map((part) => knob.querySelector(part));

  function show() {
    arc.setAttribute('stroke-dasharray', `${value * TURN} 360`);
    notch.setAttribute('transform', `rotate(${(value - 0.5) * TURN} 20 20)`);
    output.textContent = text(value);
    knob.setAttribute('aria-valuenow', Math.round(value * 100));
    knob.setAttribute('aria-valuetext', text(value));
  }
  function turn(to) {
    value = Math.min(1, Math.max(0, to));
    show();
    onInput?.(value);
  }

  let grip = null;
  knob.addEventListener('pointerdown', (event) => {
    if (event.button !== 0) return;
    event.stopPropagation();
    event.preventDefault(); // the keyboard stays where it was
    knob.setPointerCapture(event.pointerId);
    grip = { y: event.clientY, value };
  });
  knob.addEventListener('pointermove', (event) => {
    if (grip) turn(grip.value + (grip.y - event.clientY) / (event.shiftKey ? 600 : 150));
  });
  knob.addEventListener('lostpointercapture', () => {
    if (grip && grip.value !== value) onChange?.(value);
    grip = null;
  });
  knob.addEventListener('dblclick', () => {
    turn(reset);
    onChange?.(value);
  });
  let settled;
  const nudge = (event, by) => {
    event.preventDefault();
    event.stopPropagation();
    turn(value + by);
    clearTimeout(settled);
    settled = setTimeout(() => onChange?.(value), 300);
  };
  knob.addEventListener('wheel', (event) => nudge(event, event.deltaY < 0 ? 0.04 : -0.04), { passive: false });
  knob.addEventListener('keydown', (event) => {
    const by = { ArrowUp: 0.05, ArrowRight: 0.05, ArrowDown: -0.05, ArrowLeft: -0.05, PageUp: 0.2, PageDown: -0.2, Home: -1, End: 1 }[event.key];
    if (by) nudge(event, by);
  });

  return Object.assign(knob, {
    set(to, name) {
      if (name) knob.setAttribute('aria-label', name);
      if (grip) return; // in the user's hand
      value = to;
      show();
    },
  }).set(value, label) ?? knob;
}
