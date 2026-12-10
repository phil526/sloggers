// Menus, the HUD and the touch controls, all plain HTML over the 3D view. Every menu works with a mouse, a finger,
// the keyboard and a controller (focus moves with the stick or D-pad, A picks, B goes back).

import './ui.css';
import type { Game, MatchStats, UIHooks } from './game';
import { COMBO_MAX } from './game';
import { BOWLERS, type BowlerDef } from './sim/physics';
import { IS_XBOX, type Input, type PadNav } from './input';
import type { Audio } from './audio/audio';

/** "Back to arcade" shows only on the arcade site (or with ?arcade), never on the Claude link. */
export const ARCADE = /^(phil526\.github\.io|(www\.)?trocaderoarcade\.com)$/.test(location.hostname) || /[?&]arcade\b/.test(location.search);
export function goToArcade(): void { setTimeout(() => { location.href = 'https://phil526.github.io/'; }, 200); }

export interface Settings { sound: number; crowd: number; vibration: boolean; touch: 'joystick' | 'dpad'; marker: boolean; pace: 'gentle' | 'normal' | 'spicy' }
const DEFAULTS: Settings = { sound: 8, crowd: 7, vibration: true, touch: 'joystick', marker: true, pace: 'normal' };
const PACE = { gentle: 0.76, normal: 0.9, spicy: 1.05 };

type Screen = 'title' | 'pick' | 'howto' | 'settings' | 'pause' | 'results' | 'none';

const h = (tag: string, cls = '', html = ''): HTMLElement => { const e = document.createElement(tag); if (cls) e.className = cls; if (html) e.innerHTML = html; return e; };

export class UI implements UIHooks {
  readonly root = h('div', 'ui');
  private screens = new Map<Screen, HTMLElement>();
  private current: Screen = 'none';
  private back: Screen = 'title';
  private focus = 0;
  private hudEl = h('div', 'hud');
  private touchEl = h('div', 'touch');
  private stampEl = h('div', 'stamp');
  private timingEl = h('div', 'timing');
  private callEl = h('div', 'callout');
  private bonusEl = h('div', 'bonus');
  private introEl = h('div', 'introcard');
  private hintEl = h('div', 'hint');
  settings: Settings = { ...DEFAULTS };
  game!: Game;
  private lastResults: MatchStats | null = null;

  constructor(parent: HTMLElement, private input: Input, private audio: Audio) {
    try { Object.assign(this.settings, JSON.parse(localStorage.getItem('sloggers.settings') || '{}')); } catch { /* fresh */ }
    parent.appendChild(this.root);
    if (IS_XBOX || /[?&]tv\b/.test(location.search)) document.documentElement.classList.add('tv');
    this.root.append(this.hudEl, this.touchEl, this.stampEl, this.timingEl, this.callEl, this.bonusEl, this.introEl, this.hintEl);
    input.onNav = d => this.nav(d);
    input.onPause = () => this.pauseKey();
    input.onDevice = () => this.refreshHints();
    input.onGesture = () => audio.unlock();
    this.buildTouch();
    this.apply();
  }

  // ---------------------------------------------------------------- settings

  apply(): void {
    const s = this.settings;
    this.audio.setVolume(s.sound / 10);
    this.audio.setCrowd(s.crowd / 10);
    this.input.vibrate = s.vibration;
    if (this.game) { this.game.ease = PACE[s.pace]; this.game.aidMarker = s.marker; }
    this.touchEl.classList.toggle('dpad', s.touch === 'dpad');
    try { localStorage.setItem('sloggers.settings', JSON.stringify(s)); } catch { /* private mode */ }
  }

  attach(game: Game): void { this.game = game; this.apply(); this.show('title'); }

  // ---------------------------------------------------------------- screens

  private btn(label: string, fn: () => void, cls = ''): HTMLButtonElement {
    const b = h('button', 'btn ' + cls, `<span>${label}</span>`) as HTMLButtonElement;
    b.addEventListener('click', () => { this.audio.unlock(); this.audio.play('chime', 1); fn(); });
    return b;
  }

  show(s: Screen, data?: unknown): void {
    for (const el of this.screens.values()) el.remove();
    this.screens.clear();
    this.current = s;
    this.focus = 0;
    const game = this.game;
    this.root.classList.toggle('in-menu', s !== 'none' && s !== 'pause');
    this.root.classList.toggle('playing', s === 'none' || s === 'pause');
    if (s === 'none') { this.refreshHints(); return; }
    const el = h('div', 'screen ' + s);
    if (s === 'title') {
      el.append(h('div', 'logo', `<div class="logo-main">SLOGGERS</div><div class="logo-sub">ARCADE CRICKET · SMASH IT OUT OF THE GROUND</div>`));
      const menu = h('div', 'menu');
      menu.append(this.btn('PLAY', () => this.show('pick'), 'primary'), this.btn('HOW TO PLAY', () => this.show('howto')), this.btn('SETTINGS', () => { this.back = 'title'; this.show('settings'); }));
      if (ARCADE) menu.append(this.btn('BACK TO ARCADE', goToArcade, 'danger'));
      el.append(menu);
      el.append(h('div', 'coins-line', `<span class="coin"></span> ${game.coinsTotal} COINS`));
      if (IS_XBOX) el.append(h('div', 'note', 'HOLD THE MENU BUTTON, THEN CHOOSE "USE GAME CONTROLS" IF THE CONTROLLER MOVES A POINTER.<br>HOLD THE VIEW BUTTON FOR FULL SCREEN.'));
      el.append(h('div', 'note small', 'Prototype · working title'));
    } else if (s === 'pick') {
      el.append(h('h2', '', 'PICK YOUR BOWLER'));
      const beaten = game.beaten();
      const row = h('div', 'cards');
      for (const b of BOWLERS) {
        const c = h('button', 'card' + (b.boss ? ' boss' : ''), `
          <div class="card-face ${b.id}"></div>
          <div class="card-name">${b.name}${beaten.includes(b.id) ? ' <span class="tick">✔</span>' : ''}</div>
          <div class="card-title">${b.title}${b.boss ? ' · <b>BOSS</b>' : ''}</div>
          <div class="card-trick">${b.trick}</div>
          <div class="card-chase">CHASE <b>${b.target}</b> OFF <b>${b.balls}</b> BALLS · ${b.wickets} WICKETS</div>`);
        c.addEventListener('click', () => { this.audio.unlock(); this.audio.play('chime', 1); this.begin(b.id); });
        row.append(c);
      }
      el.append(row);
      const m = h('div', 'menu row'); m.append(this.btn('BACK', () => this.show('title'), 'small')); el.append(m);
    } else if (s === 'howto') {
      el.append(h('h2', '', 'HOW TO PLAY'));
      el.append(h('div', 'panel', `
        <p><b>Time your swing</b> as the ball reaches you. Gold ring = where it will bounce.</p>
        <p><b>SWING</b> is a safe drive along the ground. <b>SLOG</b> goes high and far for sixes, but miss-time it and you'll be caught.</p>
        <p><b>Aim</b> left for the leg side, right for the off side. Hit the <b>pavilion window, scoreboard, cars, tea tent or the blimp</b> for bonus runs.</p>
        <p>Good and perfect hits fill the <b>COMBO</b> meter. When it's full your next swing is a flaming <b>SUPER SHOT</b>, steered at whatever you aim for (straight = the blimp).</p>
        <div class="keys">
          <div><b>Keyboard</b> A / D or ← → aim · Space swing · K or Shift slog · Esc pause</div>
          <div><b>Controller</b> stick aim · A swing · X or RT slog · Menu pause</div>
          <div><b>Touch</b> stick (or D-pad) aim · SWING and SLOG buttons</div>
        </div>`));
      const m = h('div', 'menu row'); m.append(this.btn('BACK', () => this.show('title'), 'small')); el.append(m);
    } else if (s === 'settings') {
      el.append(h('h2', '', 'SETTINGS'));
      const p = h('div', 'panel opts');
      const st = this.settings;
      const opt = (label: string, value: () => string, change: (dir: number) => void) => {
        const r = h('button', 'opt', `<span>${label}</span><span class="val"><i>◀</i><b></b><i>▶</i></span>`);
        const upd = () => { (r.querySelector('b') as HTMLElement).textContent = value(); };
        upd();
        r.addEventListener('click', e => { const right = (e as MouseEvent).offsetX > r.clientWidth / 2 || !(e as MouseEvent).offsetX; change(right ? 1 : -1); upd(); this.apply(); this.audio.play('tick', 1); });
        (r as unknown as { change: (d: number) => void }).change = d => { change(d); upd(); this.apply(); this.audio.play('tick', 1); };
        p.append(r);
      };
      opt('Sound', () => String(st.sound), d => { st.sound = Math.max(0, Math.min(10, st.sound + d)); });
      opt('Crowd', () => String(st.crowd), d => { st.crowd = Math.max(0, Math.min(10, st.crowd + d)); });
      opt('Vibration', () => st.vibration ? 'ON' : 'OFF', () => { st.vibration = !st.vibration; });
      opt('Touch controls', () => st.touch === 'joystick' ? 'JOYSTICK' : 'D-PAD', () => { st.touch = st.touch === 'joystick' ? 'dpad' : 'joystick'; });
      opt('Bounce marker', () => st.marker ? 'ON' : 'OFF', () => { st.marker = !st.marker; });
      opt('Ball speed', () => st.pace.toUpperCase(), d => { const o: Settings['pace'][] = ['gentle', 'normal', 'spicy']; st.pace = o[Math.max(0, Math.min(2, o.indexOf(st.pace) + d))]; });
      el.append(p);
      const m = h('div', 'menu row'); m.append(this.btn('BACK', () => this.show(this.back), 'small')); el.append(m);
    } else if (s === 'pause') {
      el.append(h('h2', '', 'PAUSED'));
      const menu = h('div', 'menu');
      menu.append(
        this.btn('RESUME', () => this.resume(), 'primary'),
        this.btn('RESTART', () => this.begin(game.bowler.id)),
        this.btn('SETTINGS', () => { this.back = 'pause'; this.show('settings'); }),
        this.btn('QUIT TO MENU', () => { game.toMenu(); this.show('title'); }),
      );
      if (ARCADE) menu.append(this.btn('BACK TO ARCADE', goToArcade, 'danger'));
      el.append(menu);
    } else if (s === 'results') {
      const r = (data as MatchStats) ?? this.lastResults!;
      this.lastResults = r;
      el.append(h('h2', r.won ? 'won' : 'lost', r.won ? 'YOU WIN!' : 'SO CLOSE!'));
      const p = h('div', 'panel');
      p.append(h('div', 'stat-big', `${r.runs}<small>/${r.wkts}</small>`));
      p.append(h('div', 'stat-label', `${r.won ? 'Chased' : 'Needed'} ${r.bowler.target} against ${r.bowler.name} · ${r.balls} balls`));
      p.append(h('div', 'stats', `<div>${r.sixes}<small>Sixes</small></div><div>${r.fours}<small>Fours</small></div><div>${r.smashes}<small>Smashes</small></div><div>${r.bestCombo}<small>Best combo</small></div><div>${r.perfects}<small>Perfect hits</small></div><div>+${r.coins}<small>Coins</small></div>`));
      el.append(p);
      const menu = h('div', 'menu');
      const i = BOWLERS.findIndex(b => b.id === r.bowler.id);
      if (r.won && i < BOWLERS.length - 1) menu.append(this.btn(`NEXT: ${BOWLERS[i + 1].name}`, () => this.begin(BOWLERS[i + 1].id), 'primary'));
      menu.append(this.btn('PLAY AGAIN', () => this.begin(r.bowler.id), r.won && i < BOWLERS.length - 1 ? '' : 'primary'));
      menu.append(this.btn('PICK BOWLER', () => { game.toMenu(); this.show('pick'); }));
      menu.append(this.btn('MENU', () => { game.toMenu(); this.show('title'); }));
      el.append(menu);
    }
    this.root.append(el);
    this.screens.set(s, el);
    this.setFocus(0, false);
    this.refreshHints();
  }

  private begin(id: BowlerDef['id']): void {
    this.show('none');
    this.game.start(id);
  }

  private resume(): void { this.game.pause(false); this.show('none'); }

  private pauseKey(): void {
    const g = this.game;
    if (this.current === 'pause') return this.resume();
    if (this.current === 'none' && g.phase !== 'menu' && g.phase !== 'over') { g.pause(true); this.show('pause'); this.audio.play('tick', 1); }
  }

  private items(): HTMLElement[] {
    const el = this.screens.get(this.current);
    return el ? [...el.querySelectorAll<HTMLElement>('button')] : [];
  }

  private setFocus(i: number, sound = true): void {
    const it = this.items();
    if (!it.length) return;
    this.focus = (i + it.length) % it.length;
    it.forEach((b, k) => b.classList.toggle('focus', k === this.focus));
    if (sound) this.audio.play('tick', 1);
  }

  private nav(d: PadNav): void {
    if (this.current === 'none') return;
    const it = this.items();
    const cur = it[this.focus];
    const across = this.current === 'pick' && cur?.classList.contains('card');
    if (d === 'up' || (d === 'left' && across)) this.setFocus(this.focus - 1);
    else if (d === 'down' || (d === 'right' && across)) this.setFocus(this.focus + 1);
    else if ((d === 'left' || d === 'right') && cur?.classList.contains('opt')) (cur as unknown as { change: (n: number) => void }).change(d === 'left' ? -1 : 1);
    else if (d === 'accept') cur?.click();
    else if (d === 'back') {
      this.audio.play('tick', 1);
      if (this.current === 'pause') this.resume();
      else if (this.current === 'settings') this.show(this.back);
      else if (this.current === 'pick' || this.current === 'howto') this.show('title');
      else if (this.current === 'results') { this.game.toMenu(); this.show('title'); }
    }
  }

  // ---------------------------------------------------------------- HUD

  hud(g: Game): void {
    const s = g.stats;
    const playing = g.phase !== 'menu';
    this.hudEl.classList.toggle('on', playing && !!s);
    if (!s) return;
    const chips = Array.from({ length: g.bowler.balls }, (_, i) => {
      const v = s.log[i];
      const cls = v === undefined ? '' : v === 'W' ? 'w' : v === '6' ? 's' : v === '4' ? 'f' : v === '•' ? 'd' : 'r';
      return `<i class="${cls}">${v === undefined ? '' : v}</i>`;
    }).join('');
    const segs = Array.from({ length: COMBO_MAX }, (_, i) => `<i class="${i < g.combo ? 'on' : ''}"></i>`).join('');
    this.hudEl.innerHTML = `
      <div class="score"><div class="runs">${s.runs}<small>/${s.wkts}</small></div><div class="need">${g.needText}</div></div>
      <div class="mid"><div class="vs">${g.bowler.name}</div><div class="chips">${chips}</div></div>
      <div class="right"><button class="pause-btn" aria-label="Pause"></button><div class="coins"><span class="coin"></span>${g.coinsTotal + s.coins}</div></div>
      <div class="combo ${g.superReady ? 'ready' : ''}"><div class="combo-label">${g.superReady ? 'SUPER SHOT READY!' : 'COMBO'}</div><div class="segs">${segs}</div></div>`;
    this.hudEl.querySelector('.pause-btn')!.addEventListener('click', () => this.pauseKey());
    if (g.phase === 'ready' && s.balls === 0) this.hint();
  }

  private flash(el: HTMLElement, text: string, cls: string, ms: number): void {
    el.textContent = text;
    el.className = el.className.split(' ')[0] + ' ' + cls;
    void el.offsetWidth;
    el.classList.add('show');
    clearTimeout((el as unknown as { _t: number })._t);
    (el as unknown as { _t: number })._t = window.setTimeout(() => el.classList.remove('show'), ms);
  }

  stamp(text: string, kind: string): void { this.flash(this.stampEl, text, kind, kind === 'win' ? 2400 : 1500); }
  timing(text: string, kind: string): void { this.flash(this.timingEl, text, kind, 900); }
  call(text: string): void { this.flash(this.callEl, text, '', 1300); }
  bonus(text: string): void { this.flash(this.bonusEl, text, '', 2000); }

  intro(b: BowlerDef): void {
    this.introEl.innerHTML = `<div class="ic-top">${b.boss ? 'BOSS BOWLER' : b.title.toUpperCase()}</div><div class="ic-name">${b.name}</div><div class="ic-trick">${b.trick}</div><div class="ic-chase">CHASE ${b.target} OFF ${b.balls} BALLS</div>`;
    this.introEl.classList.remove('show'); void this.introEl.offsetWidth; this.introEl.classList.add('show');
    setTimeout(() => this.introEl.classList.remove('show'), 2800);
  }

  results(s: MatchStats): void { this.show('results', s); }

  // ---------------------------------------------------------------- touch and hints

  private touchUsed(): boolean { return this.input.touchSeen || matchMedia('(pointer: coarse)').matches; }

  refreshHints(): void {
    const playing = this.current === 'none' || this.current === 'pause';
    const touch = this.touchUsed() && !this.input.padActive;
    this.touchEl.classList.toggle('on', playing && touch);
    this.root.classList.toggle('pad', this.input.padActive);
  }

  private hint(): void {
    const t = this.touchUsed() && !this.input.padActive;
    const txt = this.input.padActive ? 'STICK AIM · Ⓐ SWING · Ⓧ / RT SLOG' : t ? 'AIM WITH THE STICK · TAP SWING OR SLOG AS THE BALL ARRIVES' : 'A / D AIM · SPACE SWING · K SLOG';
    this.flash(this.hintEl, txt, '', 3500);
  }

  private buildTouch(): void {
    const el = this.touchEl;
    // the aim stick: see-through, like NEON WARD's
    const stick = h('div', 'stick', '<div class="base"></div><div class="knob"></div>');
    const dpad = h('div', 'dpad-cross', '<div class="arm l"><i></i></div><div class="arm r"><i></i></div><div class="arm u"></div><div class="arm d"></div><div class="hub"></div>');
    const swing = h('button', 'tbtn swing', '<span>SWING</span>');
    const slog = h('button', 'tbtn slog', '<span>SLOG</span>');
    el.append(stick, dpad, swing, slog);
    const knob = stick.querySelector('.knob') as HTMLElement;
    let sid = -1, sx = 0;
    stick.addEventListener('pointerdown', e => { sid = e.pointerId; sx = e.clientX; stick.setPointerCapture(e.pointerId); e.preventDefault(); });
    stick.addEventListener('pointermove', e => {
      if (e.pointerId !== sid) return;
      const r = stick.clientWidth * 0.4;
      const dx = Math.max(-r, Math.min(r, e.clientX - sx));
      knob.style.transform = `translate(calc(-50% + ${dx}px), -50%)`;
      this.input.touchAim = Math.abs(dx) < r * 0.15 ? 0 : dx / r;
    });
    const endStick = (e: PointerEvent) => { if (e.pointerId !== sid) return; sid = -1; knob.style.transform = ''; this.input.touchAim = 0; };
    stick.addEventListener('pointerup', endStick); stick.addEventListener('pointercancel', endStick);
    // the D-pad: hold left or right
    const arm = (cls: string, v: number) => {
      const a = dpad.querySelector('.arm.' + cls) as HTMLElement;
      a.addEventListener('pointerdown', e => { e.preventDefault(); a.classList.add('down'); this.input.touchAim = v; });
      const up = () => { a.classList.remove('down'); if (this.input.touchAim === v) this.input.touchAim = 0; };
      a.addEventListener('pointerup', up); a.addEventListener('pointercancel', up); a.addEventListener('pointerleave', up);
    };
    arm('l', -1); arm('r', 1);
    for (const [b, a] of [[swing, 'swing'], [slog, 'slog']] as const) {
      b.addEventListener('pointerdown', e => { e.preventDefault(); b.classList.add('down'); this.input.press(a); });
      const up = () => b.classList.remove('down');
      b.addEventListener('pointerup', up); b.addEventListener('pointercancel', up); b.addEventListener('pointerleave', up);
    }
    el.addEventListener('contextmenu', e => e.preventDefault());
  }
}
