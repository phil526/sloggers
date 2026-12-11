// Menus, the HUD and the touch controls, all plain HTML over the 3D view. Every menu works with a mouse, a finger,
// the keyboard and a controller (focus moves with the stick or D-pad, A picks, B goes back).

import './ui.css';
import type { Game, MatchStats, UIHooks } from './game';
import { COMBO_MAX, GROUND_OF } from './game';
import { GROUND_NAME } from './render/scenery';
import { BOWLERS, type BowlerDef } from './sim/physics';
import { BATS, KITS, LIFE_PRICE, MISSIONS } from './meta';
import { IS_XBOX, type Input, type PadNav } from './input';
import type { Audio } from './audio/audio';

/** "Back to arcade" shows only on the arcade site (or with ?arcade), never on the Claude link. */
export const ARCADE = /^(phil526\.github\.io|(www\.)?trocaderoarcade\.com)$/.test(location.hostname) || /[?&]arcade\b/.test(location.search);
export function goToArcade(): void { setTimeout(() => { location.href = 'https://phil526.github.io/'; }, 200); }

export interface Settings { sound: number; crowd: number; music: number; vibration: boolean; touch: 'joystick' | 'dpad'; marker: boolean; pace: 'gentle' | 'normal' | 'spicy' }
const DEFAULTS: Settings = { sound: 8, crowd: 7, music: 6, vibration: true, touch: 'joystick', marker: true, pace: 'normal' };
const PACE = { gentle: 0.76, normal: 0.9, spicy: 1.05 };

type Screen = 'title' | 'pick' | 'howto' | 'settings' | 'pause' | 'results' | 'shop' | 'none';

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
  private glintEl = h('div', 'glint');
  private timingEl = h('div', 'timing');
  private callEl = h('div', 'callout');
  private bonusEl = h('div', 'bonus');
  private introEl = h('div', 'introcard');
  private hintEl = h('div', 'hint');
  private shotEl = h('div', 'shotinfo');
  private runEl = h('div', 'runcall');
  private dramaEl = h('div', 'dramabar');
  private missionEl = h('div', 'missionpop');
  private shotKey = '';
  settings: Settings = { ...DEFAULTS };
  game!: Game;
  private lastResults: MatchStats | null = null;

  constructor(parent: HTMLElement, private input: Input, private audio: Audio) {
    try { Object.assign(this.settings, JSON.parse(localStorage.getItem('sloggers.settings') || '{}')); } catch { /* fresh */ }
    parent.appendChild(this.root);
    if (IS_XBOX || /[?&]tv\b/.test(location.search)) document.documentElement.classList.add('tv');
    this.root.append(this.glintEl, this.hudEl, this.dramaEl, this.touchEl, this.stampEl, this.timingEl, this.callEl, this.bonusEl, this.introEl, this.hintEl, this.shotEl, this.runEl, this.missionEl);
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
    this.audio.setMusic(s.music / 10);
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
      el.append(h('div', 'logo', `<div class="logo-art" role="img" aria-label="SLOGGERS"></div><div class="logo-sub">ARCADE CRICKET · SMASH IT OUT OF THE GROUND</div>`));
      const menu = h('div', 'menu');
      menu.append(this.btn('PLAY', () => this.show('pick'), 'primary'), this.btn('SHOP', () => this.show('shop')), this.btn('HOW TO PLAY', () => this.show('howto')), this.btn('SETTINGS', () => { this.back = 'title'; this.show('settings'); }));
      if (ARCADE) menu.append(this.btn('BACK TO ARCADE', goToArcade, 'danger'));
      el.append(menu);
      el.append(h('div', 'coins-line', `<span class="coin"></span> ${game.coinsTotal} COINS`));
      if (IS_XBOX) el.append(h('div', 'note', 'HOLD THE MENU BUTTON, THEN CHOOSE "USE GAME CONTROLS" IF THE CONTROLLER MOVES A POINTER.<br>HOLD THE VIEW BUTTON FOR FULL SCREEN.'));
      el.append(h('div', 'note small', 'Prototype 0.10 · working title'));
    } else if (s === 'pick') {
      el.append(h('h2', '', 'PICK YOUR BOWLER'));
      const beaten = game.beaten();
      const row = h('div', 'cards');
      for (const b of BOWLERS) {
        const st = game.save.stars[b.id] ?? [];
        const stars = [0, 1, 2].map(i => `<i class="${st[i] ? 'on' : ''}">★</i>`).join('');
        const pic = game.portrait(b.id);
        const kind = b.boss ? 'TRICKS' : b.title.split(' ')[0].toUpperCase();
        const c = h('button', 'card tcard ' + b.id + (b.boss ? ' boss' : ''), `
          <div class="tc-top"><span class="tc-name">${b.name}${beaten.includes(b.id) ? ' <span class="tick">✔</span>' : ''}</span><span class="tc-kind">${kind}</span></div>
          <div class="tc-pic card-face ${b.id}"${pic ? ` style="background-image:url(${pic})"` : ''}>${b.boss ? '<div class="tc-stamp">BOSS</div>' : ''}<div class="tc-ground">${GROUND_NAME[GROUND_OF[b.id]]}</div></div>
          <div class="card-stars">${stars}</div>
          <div class="card-trick">${b.trick}</div>
          <div class="card-chase">CHASE <b>${b.target}</b> OFF <b>${b.balls}</b> BALLS · ${b.wickets} WICKETS</div><i class="tc-shine"></i>`);
        c.addEventListener('click', () => { this.audio.unlock(); this.audio.play('chime', 1); this.begin(b.id); });
        row.append(c);
      }
      el.append(row);
      const m = h('div', 'menu row'); m.append(this.btn('BACK', () => this.show('title'), 'small')); el.append(m);
    } else if (s === 'howto') {
      el.append(h('h2', '', 'HOW TO PLAY'));
      el.append(h('div', 'panel howto-panel', `
        <p><b>Time your swing</b> as the ball reaches you. Gold ring = where it will bounce.</p>
        <p><b>SWING</b> is a safe drive. Hold <b>up</b> to <b>LOFT</b> it over the infield, <b>down</b> to keep it <b>ALONG THE GROUND</b> (no catches).</p>
        <p><b>SLOG</b> goes high and far. <b>Hold SLOG to charge</b> and let go as the ball arrives: more power, but a smaller sweet spot. Hold <b>down</b> with SLOG to <b>SCOOP</b> it over the keeper.</p>
        <p><b>Footwork:</b> step <b>down the pitch</b> to slow balls (easier timing, but miss and you're <b>stumped</b>) or <b>rock back</b> to fast ones.</p>
        <p><b>Read the hand:</b> the bowler's hand glows before a trick ball. <span class="t-fire">Orange</span> fireball, <span class="t-red">red</span> bouncer, <span class="t-yel">yellow</span> yorker, <span class="t-blue">blue</span> spin, <span class="t-purp">purple</span> wobble, <span class="t-moon">white</span> moon ball, <span class="t-grn">green</span> sneaky one.</p>
        <p><b>Runs:</b> the batters take a safe single. <b>Tap SWING</b> while they run to go for 2 or 3, but push your luck and you're <b>run out</b>.</p>
        <p><b>Aim</b> left for the leg side, right for the off side. Hit the <b>pavilion window, scoreboard, cars, tea tent or the blimp</b> for bonus runs. Score in one place and the bowler <b>moves a fielder</b> there. Hit two sixes and the bowler <b>loses their temper</b>.</p>
        <p>Good and perfect hits fill the <b>COMBO</b> meter. When it's full your next swing is a flaming <b>SUPER SHOT</b>, steered at whatever you aim for (straight = the blimp).</p>
        <p>Each bowler has <b>3 missions</b> (★). Spend coins in the <b>SHOP</b> on bats, kits and second lives.</p>
        <div class="keys">
          <div><b>Keyboard</b> A / D aim · W / S loft / ground · Space swing · hold K or Shift slog · E step in · Q rock back · Esc pause</div>
          <div><b>Controller</b> stick aim, up / down for shots · A swing · hold X or RT slog · RB step in · LB rock back · Menu pause</div>
          <div><b>Touch</b> stick (or D-pad) aim and up / down · SWING · hold SLOG · STEP IN and BACK buttons</div>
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
      opt('Music', () => String(st.music), d => { st.music = Math.max(0, Math.min(10, st.music + d)); });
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
      el.append(this.missionList(game.bowler.id, game.missionsDone));
      el.append(menu);
    } else if (s === 'shop') {
      el.append(h('h2', '', 'SHOP'));
      el.append(h('div', 'coins-line', `<span class="coin"></span> ${game.coinsTotal} COINS`));
      const p = h('div', 'panel shop-list');
      const sv = game.save;
      const row = (name: string, blurb: string, right: string, cls: string, fn: () => void) => {
        const b = h('button', 'shop-item ' + cls, `<span class="si-name">${name}</span><span class="si-blurb">${blurb}</span><span class="si-right">${right}</span>`);
        b.addEventListener('click', () => { this.audio.unlock(); fn(); });
        p.append(b);
      };
      const refresh = () => { const f = this.focus; this.show('shop'); this.setFocus(f, false); };
      const buy = (id: string, price: number, then: () => void) => {
        if (game.buy(id, price)) { this.audio.play('coin', 0.9); then(); refresh(); }
        else { this.audio.play('beep', 0.6); this.bonus('NOT ENOUGH COINS'); }
      };
      p.append(h('div', 'shop-head', 'BATS'));
      for (const b of BATS) {
        const own = sv.owned.includes(b.id), on = sv.bat === b.id;
        row(b.name, b.blurb, on ? 'EQUIPPED' : own ? 'USE' : `<span class="coin"></span>${b.price}`, on ? 'on' : own ? 'own' : '',
          () => own ? (game.equip('bat', b.id), this.audio.play('chime', 1), refresh()) : buy(b.id, b.price, () => game.equip('bat', b.id)));
      }
      p.append(h('div', 'shop-head', 'KITS'));
      for (const k of KITS) {
        const own = sv.owned.includes(k.id), on = sv.kit === k.id;
        row(k.name, k.blurb, on ? 'EQUIPPED' : own ? 'USE' : `<span class="coin"></span>${k.price}`, on ? 'on' : own ? 'own' : '',
          () => own ? (game.equip('kit', k.id), this.audio.play('chime', 1), refresh()) : buy(k.id, k.price, () => game.equip('kit', k.id)));
      }
      p.append(h('div', 'shop-head', 'EXTRAS'));
      row(`Second Life${sv.lives ? ` (you have ${sv.lives})` : ''}`, 'Your first wicket in a match doesn\'t count: a dropped catch, a no-ball. Used up when it saves you.', `<span class="coin"></span>${LIFE_PRICE}`, '', () => buy('life', LIFE_PRICE, () => {}));
      el.append(p);
      const m = h('div', 'menu row'); m.append(this.btn('BACK', () => this.show('title'), 'small')); el.append(m);
    } else if (s === 'results') {
      const r = (data as MatchStats) ?? this.lastResults!;
      this.lastResults = r;
      el.append(h('h2', r.won ? 'won' : 'lost', r.won ? 'YOU WIN!' : 'SO CLOSE!'));
      const p = h('div', 'panel');
      p.append(h('div', 'stat-big', `${r.runs}<small>/${r.wkts}</small>`));
      p.append(h('div', 'stat-label', `${r.won ? 'Chased' : 'Needed'} ${r.bowler.target} against ${r.bowler.name} · ${r.balls} balls`));
      p.append(h('div', 'stats', `<div>${r.sixes}<small>Sixes</small></div><div>${r.fours}<small>Fours</small></div><div>${r.smashes}<small>Smashes</small></div><div>${r.bestCombo}<small>Best combo</small></div><div>${r.perfects}<small>Perfect hits</small></div><div>+${r.coins}<small>Coins</small></div>`));
      el.append(p);
      el.append(this.missionList(r.bowler.id, game.missionsDone));
      const menu = h('div', 'menu');
      const i = BOWLERS.findIndex(b => b.id === r.bowler.id);
      if (r.won && i < BOWLERS.length - 1) menu.append(this.btn(`NEXT: ${BOWLERS[i + 1].name}`, () => this.begin(BOWLERS[i + 1].id), 'primary'));
      menu.append(this.btn('PLAY AGAIN', () => this.begin(r.bowler.id), r.won && i < BOWLERS.length - 1 ? '' : 'primary'));
      menu.append(this.btn('PICK BOWLER', () => { game.toMenu(); this.show('pick'); }));
      menu.append(this.btn('SHOP', () => { game.toMenu(); this.show('shop'); }));
      menu.append(this.btn('MENU', () => { game.toMenu(); this.show('title'); }));
      el.append(menu);
    }
    this.root.append(el);
    this.screens.set(s, el);
    this.setFocus(0, false);
    this.refreshHints();
  }

  private missionList(id: BowlerDef['id'], done: boolean[]): HTMLElement {
    const ever = this.game.save.stars[id] ?? [];
    return h('div', 'missions', `<div class="m-head">MISSIONS</div>` + MISSIONS[id].map((m, i) =>
      `<div class="m ${done[i] ? 'done' : ever[i] ? 'ever' : ''}"><i>★</i>${m.text}</div>`).join(''));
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
    try { it[this.focus].scrollIntoView({ block: 'nearest' }); } catch { /* old browser */ }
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
      else if (this.current === 'pick' || this.current === 'howto' || this.current === 'shop') this.show('title');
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
      <div class="mid"><div class="vs">${g.bowler.name}${g.angry > 0 ? ' <span class="angry">ANGRY!</span>' : ''}</div><div class="chips">${chips}</div></div>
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

  intro(b: BowlerDef, ground: string): void {
    this.introEl.innerHTML = `<div class="ic-ground">${ground}</div><div class="ic-top">${b.boss ? 'BOSS BOWLER' : b.title.toUpperCase()}</div><div class="ic-name">${b.name}</div><div class="ic-trick">${b.trick}</div><div class="ic-chase">CHASE ${b.target} OFF ${b.balls} BALLS</div><div class="ic-missions">${MISSIONS[b.id].map(m => `<span>★ ${m.text}</span>`).join('')}</div>`;
    this.introEl.classList.remove('show'); void this.introEl.offsetWidth; this.introEl.classList.add('show');
    setTimeout(() => this.introEl.classList.remove('show'), 3000);
  }

  results(s: MatchStats): void { this.show('results', s); }

  shot(label: string, charge: number, step: number): void {
    const k = `${label}|${Math.round(charge * 20)}|${step}`;
    if (k === this.shotKey) return;
    this.shotKey = k;
    this.shotEl.classList.toggle('on', !!label);
    if (!label) return;
    this.shotEl.innerHTML = `<div class="sh-label">${label}${step > 0 ? ' · DOWN THE PITCH' : step < 0 ? ' · BACK' : ''}</div>` +
      (charge > 0 ? `<div class="power ${charge >= 1 ? 'max' : ''}"><i style="width:${Math.round(charge * 100)}%"></i><span>${charge >= 1 ? 'MAX POWER' : 'POWER'}</span></div>` : '');
  }

  runPrompt(next: number | null): void {
    this.runEl.classList.toggle('on', next !== null);
    if (next === null) return;
    const how = this.input.padActive ? 'Ⓐ' : this.touchUsed() ? 'TAP SWING' : 'SPACE';
    this.runEl.innerHTML = next === 1 ? `${how}: RUN!` : `${how}: GO FOR ${next}?`;
  }

  /** A warm golden flash over the screen on a perfect hit (fiery orange on a SUPER shot); never white. */
  glint(superShot = false): void {
    const el = this.glintEl;
    el.className = 'glint' + (superShot ? ' super' : '');
    void el.offsetWidth;
    el.classList.add('show');
  }

  /** Replays get the tilt-shift blur bands like the menus. */
  replay(on: boolean): void { this.root.classList.toggle('replaying', on); }

  sixcam(on: boolean): void {
    this.root.classList.toggle('sixcam', on);
  }

  drama(text: string | null): void {
    this.root.classList.toggle('drama', !!text);
    this.dramaEl.textContent = text ?? '';
  }

  mission(text: string): void { this.flash(this.missionEl, text, '', 2600); }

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
    const txt = this.input.padActive ? 'STICK AIM (UP LOFT, DOWN GROUND) · Ⓐ SWING · HOLD Ⓧ / RT SLOG · RB / LB FOOTWORK' : t ? 'STICK AIMS (UP LOFT, DOWN GROUND) · TAP SWING OR HOLD SLOG AS THE BALL ARRIVES' : 'A / D AIM · W / S LOFT / GROUND · SPACE SWING · HOLD K SLOG · E / Q FOOTWORK';
    this.flash(this.hintEl, txt, '', 3500);
  }

  private buildTouch(): void {
    const el = this.touchEl;
    // the aim stick: see-through, like NEON WARD's
    const stick = h('div', 'stick', '<div class="base"></div><div class="knob"></div>');
    const dpad = h('div', 'dpad-cross', '<div class="arm l"><i></i></div><div class="arm r"><i></i></div><div class="arm u"><i></i></div><div class="arm d"><i></i></div><div class="hub"></div>');
    const swing = h('button', 'tbtn swing', '<span>SWING</span>');
    const slog = h('button', 'tbtn slog', '<span>SLOG</span>');
    const stepIn = h('button', 'sbtn in', '<span>STEP IN</span>');
    const stepBack = h('button', 'sbtn back', '<span>BACK</span>');
    el.append(stick, dpad, swing, slog, stepIn, stepBack);
    const knob = stick.querySelector('.knob') as HTMLElement;
    let sid = -1, sx = 0, sy = 0;
    stick.addEventListener('pointerdown', e => { sid = e.pointerId; sx = e.clientX; sy = e.clientY; stick.setPointerCapture(e.pointerId); e.preventDefault(); });
    stick.addEventListener('pointermove', e => {
      if (e.pointerId !== sid) return;
      const r = stick.clientWidth * 0.4;
      let dx = e.clientX - sx, dy = e.clientY - sy;
      const len = Math.hypot(dx, dy);
      if (len > r) { dx *= r / len; dy *= r / len; }
      knob.style.transform = `translate(calc(-50% + ${dx}px), calc(-50% + ${dy}px))`;
      this.input.touchAim = Math.abs(dx) < r * 0.15 ? 0 : dx / r;
      this.input.touchVert = Math.abs(dy) < r * 0.35 ? 0 : -dy / r;
    });
    const endStick = (e: PointerEvent) => { if (e.pointerId !== sid) return; sid = -1; knob.style.transform = ''; this.input.touchAim = 0; this.input.touchVert = 0; };
    stick.addEventListener('pointerup', endStick); stick.addEventListener('pointercancel', endStick);
    // the D-pad: hold left or right to aim, up or down for the shot
    const arm = (cls: string, v: number, vert: boolean) => {
      const a = dpad.querySelector('.arm.' + cls) as HTMLElement;
      a.addEventListener('pointerdown', e => { e.preventDefault(); a.classList.add('down'); if (vert) this.input.touchVert = v; else this.input.touchAim = v; });
      const up = () => { a.classList.remove('down'); if (vert) { if (this.input.touchVert === v) this.input.touchVert = 0; } else if (this.input.touchAim === v) this.input.touchAim = 0; };
      a.addEventListener('pointerup', up); a.addEventListener('pointercancel', up); a.addEventListener('pointerleave', up);
    };
    arm('l', -1, false); arm('r', 1, false); arm('u', 1, true); arm('d', -1, true);
    const tap = (b: HTMLElement, a: 'swing' | 'stepIn' | 'stepBack') => {
      b.addEventListener('pointerdown', e => { e.preventDefault(); b.classList.add('down'); this.input.press(a); });
      const up = () => b.classList.remove('down');
      b.addEventListener('pointerup', up); b.addEventListener('pointercancel', up); b.addEventListener('pointerleave', up);
    };
    tap(swing, 'swing'); tap(stepIn, 'stepIn'); tap(stepBack, 'stepBack');
    // SLOG: hold to charge, let go to hit
    slog.addEventListener('pointerdown', e => { e.preventDefault(); slog.classList.add('down'); slog.setPointerCapture(e.pointerId); this.input.touchSlog(true); });
    const slogUp = () => { if (!slog.classList.contains('down')) return; slog.classList.remove('down'); this.input.touchSlog(false); };
    slog.addEventListener('pointerup', slogUp); slog.addEventListener('pointercancel', slogUp);
    el.addEventListener('contextmenu', e => e.preventDefault());
  }
}
