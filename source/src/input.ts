// Keyboard, touch and controller, turned into a few game actions: aim (-1 leg side .. +1 off side), SWING, SLOG
// and pause, plus menu moves. Built on Powder Panic's input (itself from RUSH HOUR), including the Edge-on-Xbox
// handling: the controller can arrive as "Gamepad..." keys, and B is the browser's Back button.

export type PadNav = 'up' | 'down' | 'left' | 'right' | 'accept' | 'back';
export type Action = 'left' | 'right' | 'swing' | 'slog' | 'pause';

export const ACTIONS: { id: Action; label: string }[] = [
  { id: 'left', label: 'Aim leg side (left)' },
  { id: 'right', label: 'Aim off side (right)' },
  { id: 'swing', label: 'Swing (safe drive)' },
  { id: 'slog', label: 'Slog (big hit, risky)' },
  { id: 'pause', label: 'Pause' },
];

export type Bindings = Record<Action, string[]>;
export const DEFAULT_BINDINGS: Bindings = {
  left: ['KeyA', 'ArrowLeft'],
  right: ['KeyD', 'ArrowRight'],
  swing: ['Space', 'KeyJ'],
  slog: ['KeyK', 'KeyL', 'ShiftLeft', 'ShiftRight'],
  pause: ['Escape', 'KeyP'],
};

export function keyLabel(code: string): string {
  if (!code) return '—';
  if (code.startsWith('Key')) return code.slice(3);
  if (code.startsWith('Digit')) return code.slice(5);
  const names: Record<string, string> = { ArrowLeft: '←', ArrowRight: '→', ArrowUp: '↑', ArrowDown: '↓', Space: 'Space', ShiftLeft: 'Shift', ShiftRight: 'R Shift', Escape: 'Esc', Enter: 'Enter' };
  return names[code] ?? code;
}

export const PAD = { a: 0, b: 1, x: 2, y: 3, lb: 4, rb: 5, lt: 6, rt: 7, view: 8, menu: 9, ls: 10, rs: 11, up: 12, down: 13, left: 14, right: 15 };
export const IS_XBOX = /\bXbox\b/i.test(navigator.userAgent) || /[?&]xbox\b/.test(location.search);

/** Edge on Xbox sends the controller as keys unless told otherwise (Microsoft's documented opt-out). */
try { (navigator as unknown as { gamepadInputEmulation?: string }).gamepadInputEmulation = 'gamepad'; } catch { /* not there */ }

export class Input {
  bindings: Bindings = structuredClone(DEFAULT_BINDINGS);
  enabled = false;                       // batting controls live (a match is in play)
  onPause: () => void = () => {};
  onNav: (d: PadNav) => void = () => {};
  onGesture: () => void = () => {};
  onDevice: () => void = () => {};
  captureKey: ((code: string) => void) | null = null;
  padActive = false; padSeen = false; touchSeen = false;
  /** Touch aim from the on-screen stick or D-pad, -1..1. */
  touchAim = 0;
  vibrate = true;

  private held = new Set<string>();
  private edge = { swing: false, slog: false };
  private padWas: boolean[] = [];
  private padAim = 0;
  private padDir = { left: false, right: false, up: false, down: false };
  private rep = { dir: '' as PadNav | '', at: 0, polls: 0 };
  private keyAt = -1e9; private padAt = -1e9;
  private mouseTravel = 0;

  constructor() {
    window.addEventListener('keydown', e => this.keyDown(e));
    window.addEventListener('keyup', e => { this.held.delete(e.code); this.held.delete(e.key); });
    window.addEventListener('blur', () => { this.held.clear(); this.touchAim = 0; });
    window.addEventListener('pointerdown', e => { this.onGesture(); if (e.pointerType === 'touch') this.touchSeen = true; this.notPad(); }, { capture: true });
    window.addEventListener('mousemove', e => { if (!this.padActive) return; this.mouseTravel += Math.abs(e.movementX) + Math.abs(e.movementY); if (this.mouseTravel > 24) { this.mouseTravel = 0; this.notPad(); } });
    if (IS_XBOX) {
      // one B press must not leave the game: keep a spare history entry and put it back each time
      const guard = () => { try { history.pushState({ slg: 1 }, ''); } catch { /* ignore */ } };
      window.addEventListener('pointerdown', guard, { once: true });
      window.addEventListener('keydown', guard, { once: true });
      window.addEventListener('popstate', () => { guard(); this.onNav('back'); });
    }
  }

  private notPad(): void { if (this.padActive) { this.padActive = false; this.onDevice(); } }

  private actionFor(code: string): Action | null {
    for (const a of ACTIONS) if (this.bindings[a.id].includes(code)) return a.id;
    return null;
  }

  private keyDown(e: KeyboardEvent): void {
    this.onGesture();
    // a console's browser may deliver the controller as keys
    if (e.key && e.key.startsWith('Gamepad')) { e.preventDefault(); this.gamepadKey(e.key, e.repeat); return; }
    if (performance.now() - this.padAt < 120) { e.preventDefault(); return; }
    this.keyAt = performance.now();
    this.notPad();
    if (this.captureKey) { e.preventDefault(); const fn = this.captureKey; this.captureKey = null; fn(e.code); return; }
    const a = this.actionFor(e.code);
    if (a && (this.enabled || a === 'pause')) e.preventDefault();
    if (e.repeat) return;
    this.held.add(e.code);
    if (!this.enabled) {
      const nav: Record<string, PadNav> = { ArrowUp: 'up', ArrowDown: 'down', ArrowLeft: 'left', ArrowRight: 'right', KeyW: 'up', KeyS: 'down', KeyA: 'left', KeyD: 'right', Enter: 'accept', Space: 'accept', Escape: 'back', Backspace: 'back' };
      const n = nav[e.code];
      if (n) { e.preventDefault(); this.onNav(n); return; }
    }
    if (a === 'pause') { this.onPause(); return; }
    if (!this.enabled) return;
    if (a === 'swing') this.edge.swing = true;
    if (a === 'slog') this.edge.slog = true;
  }

  private gamepadKey(key: string, repeat: boolean): void {
    this.padAt = performance.now();
    if (!this.padActive) { this.padActive = true; this.padSeen = true; this.onDevice(); }
    const map: Record<string, string> = { GamepadDPadLeft: 'left', GamepadDPadRight: 'right', GamepadDPadUp: 'up', GamepadDPadDown: 'down', GamepadLeftThumbstickLeft: 'left', GamepadLeftThumbstickRight: 'right', GamepadLeftThumbstickUp: 'up', GamepadLeftThumbstickDown: 'down' };
    const dir = map[key];
    if (this.enabled) {
      if (dir === 'left' || dir === 'right') { this.held.add('pad-' + dir); setTimeout(() => this.held.delete('pad-' + dir), 260); }
      if (repeat) return;
      if (key === 'GamepadA') this.edge.swing = true;
      else if (key === 'GamepadX' || key === 'GamepadRightTrigger' || key === 'GamepadRightShoulder') this.edge.slog = true;
      else if (key === 'GamepadMenu' || key === 'GamepadY') this.onPause();
      return;
    }
    if (dir) { this.onNav(dir as PadNav); return; }
    if (repeat) return;
    if (key === 'GamepadA') this.onNav('accept');
    else if (key === 'GamepadB') this.onNav('back');
    else if (key === 'GamepadMenu' || key === 'GamepadY') this.onPause();
  }

  // ---- on-screen buttons
  press(a: 'swing' | 'slog'): void { this.onGesture(); if (this.enabled) this.edge[a] = true; }

  private firstPad(): Gamepad | null {
    let pads: (Gamepad | null)[] = [];
    try { pads = navigator.getGamepads ? [...navigator.getGamepads()] : []; } catch { return null; }
    let any: Gamepad | null = null;
    for (const g of pads) { if (!g || !g.connected || g.buttons.length < 4) continue; if (g.mapping === 'standard') return g; any ??= g; }
    return any;
  }

  rumble(strong: number, weak: number, ms: number): void {
    if (!this.vibrate) return;
    const pad = this.firstPad() as (Gamepad & { vibrationActuator?: { playEffect?: (t: string, p: object) => Promise<unknown> } }) | null;
    try { void pad?.vibrationActuator?.playEffect?.('dual-rumble', { startDelay: 0, duration: ms, strongMagnitude: strong, weakMagnitude: weak })?.catch?.(() => {}); } catch { /* no */ }
    try { if (!pad && this.touchSeen && navigator.vibrate) navigator.vibrate(Math.min(60, ms / 3)); } catch { /* no */ }
  }

  /** Read the controller once a frame. */
  poll(now: number): void {
    const pad = this.firstPad();
    if (!pad) { this.padAim = 0; this.padWas.length = 0; return; }
    const down = (i: number) => { const b = pad.buttons[i]; return !!b && (b.pressed || b.value > 0.5); };
    const was = this.padWas;
    const hit = (i: number) => down(i) && !was[i];
    const ax = pad.axes[0] ?? 0, ay = pad.axes[1] ?? 0;
    const dz = (v: number) => Math.abs(v) < 0.22 ? 0 : (v - Math.sign(v) * 0.22) / 0.78;
    this.padAim = Math.max(-1, Math.min(1, dz(ax) + (down(PAD.right) ? 1 : 0) - (down(PAD.left) ? 1 : 0)));
    const lean = (v: number, h: boolean) => v > (h ? 0.35 : 0.6);
    const d = this.padDir;
    const next = { left: down(PAD.left) || lean(-ax, d.left), right: down(PAD.right) || lean(ax, d.right), up: down(PAD.up) || lean(-ay, d.up), down: down(PAD.down) || lean(ay, d.down) };
    let used = next.left || next.right || next.up || next.down, fresh = false;
    for (let i = 0; i < pad.buttons.length; i++) if (down(i)) { used = true; if (!was[i]) fresh = true; }
    if (used && !this.padActive) { this.padActive = true; this.padSeen = true; this.mouseTravel = 0; this.onDevice(); }
    if (fresh) this.onGesture();
    const echo = used && performance.now() - this.keyAt < 120;
    const act = () => { this.padAt = performance.now(); };
    if (!echo) {
      if (this.captureKey) {
        if (hit(PAD.b)) { act(); const fn = this.captureKey; this.captureKey = null; fn('Escape'); }
      } else if (this.enabled) {
        if (hit(PAD.a)) { this.edge.swing = true; act(); }
        if (hit(PAD.x) || hit(PAD.rt) || hit(PAD.rb)) { this.edge.slog = true; act(); }
        if (hit(PAD.menu) || hit(PAD.y) || (down(PAD.ls) && down(PAD.rs) && (hit(PAD.ls) || hit(PAD.rs)))) { act(); this.onPause(); }
      } else {
        let go: PadNav | '' = '';
        const turned = (k: 'left' | 'right' | 'up' | 'down') => next[k] && !d[k];
        for (const k of ['up', 'down', 'left', 'right'] as const) if (turned(k)) go = k;
        const heldDir = (['up', 'down', 'left', 'right'] as const).find(k => next[k]) ?? '';
        const rep = this.rep;
        if (go) { rep.dir = go; rep.at = now + 420; rep.polls = 8; }
        else if (heldDir && heldDir === rep.dir) { if (--rep.polls <= 0 && now >= rep.at) { go = heldDir; rep.at = now + 150; rep.polls = 3; } }
        else rep.dir = '';
        if (hit(PAD.a)) go = 'accept'; else if (hit(PAD.b)) go = 'back';
        if (go) { act(); this.onNav(go); }
        else if (hit(PAD.menu) || hit(PAD.y)) { act(); this.onPause(); }
      }
    }
    d.left = next.left; d.right = next.right; d.up = next.up; d.down = next.down;
    for (let i = 0; i < pad.buttons.length; i++) was[i] = down(i);
  }

  /** Where the player is aiming now, -1 (leg side) .. +1 (off side). */
  aim(): number {
    let k = 0;
    for (const c of this.bindings.left) if (this.held.has(c)) k -= 1;
    for (const c of this.bindings.right) if (this.held.has(c)) k += 1;
    if (this.held.has('pad-left')) k -= 1;
    if (this.held.has('pad-right')) k += 1;
    k = Math.max(-1, Math.min(1, k));
    if (Math.abs(this.padAim) > Math.abs(k)) k = this.padAim;
    if (Math.abs(this.touchAim) > Math.abs(k)) k = this.touchAim;
    return k;
  }

  take(): { swing: boolean; slog: boolean } {
    const r = { ...this.edge };
    this.edge.swing = this.edge.slog = false;
    return r;
  }
}
