/**
 * SettingsBar — dropdown-style selectors for viz settings.
 *
 * Settings:
 *   - tier:   auto | high | medium | low
 *   - mode:   auto | progressive | hub-only
 *   - layout: auto | force | radial | sphere3d    (3D mode)
 *   - hulls:  on | off
 *   - glass:  on | off
 *
 * Persisted in localStorage. Calls onChange(name, value) whenever a setting
 * is changed. Each pill is now a dropdown: click to open, click an option
 * to select, click outside to close.
 */
const STORAGE_KEY = 'graphify-viz-settings';

const DEFAULTS = {
  tier: 'auto',
  mode: 'auto',
  layout: 'auto',
  hulls: 'on',
  glass: 'on',
};

const OPTIONS = {
  tier: ['auto', 'high', 'medium', 'low'],
  mode: ['auto', 'progressive', 'hub-only', 'flat'],
  layout: ['auto', 'force', 'radial', 'sphere3d'],
  hulls: ['on', 'off'],
  glass: ['on', 'off'],
};

const ICONS = {
  tier: '⚡',
  mode: '↻',
  layout: '⌬',
  hulls: '◆',
  glass: '◐',
};

const DISPLAY = {
  tier: { auto: 'auto', high: 'high', medium: 'mid', low: 'low' },
  mode: { auto: 'auto', progressive: 'full', 'hub-only': 'hub', flat: 'flat' },
  layout: { auto: 'auto', force: 'force', radial: 'radial', sphere3d: '3D' },
  hulls: { on: 'on', off: 'off' },
  glass: { on: 'on', off: 'off' },
};

export class SettingsBar {
  constructor({ container, onChange }) {
    this.container = container;
    this.onChange = onChange;
    this.values = this._load();
    this._render();
    this._bindGlobal();
  }

  get(name) {
    return this.values[name];
  }

  set(name, value) {
    if (this.values[name] === value) return;
    this.values[name] = value;
    this._save();
    this._updateLabel(name);
    if (this.onChange) this.onChange(name, value);
  }

  _render() {
    this.container.innerHTML = '';
    this._menus = {};
    for (const name of Object.keys(OPTIONS)) {
      const pill = document.createElement('div');
      pill.className = 'setting-pill';
      pill.dataset.setting = name;
      pill.setAttribute('role', 'button');
      pill.setAttribute('tabindex', '0');
      pill.setAttribute('aria-haspopup', 'listbox');
      pill.setAttribute('aria-expanded', 'false');
      pill.innerHTML = `<span class="pill-icon">${ICONS[name]}</span><span class="pill-label"></span><span class="pill-caret">▾</span>`;
      this.container.appendChild(pill);

      const menu = document.createElement('div');
      menu.className = 'setting-menu';
      menu.dataset.menu = name;
      menu.setAttribute('role', 'listbox');
      menu.setAttribute('aria-label', `${name} options`);
      menu.setAttribute('tabindex', '-1');
      for (const v of OPTIONS[name]) {
        const opt = document.createElement('button');
        opt.type = 'button';
        opt.className = 'setting-option';
        opt.dataset.value = v;
        opt.setAttribute('role', 'option');
        opt.setAttribute('aria-selected', 'false');
        opt.textContent = v;
        menu.appendChild(opt);
      }
      // Append menu to <body>, NOT inside this.container. The sidebar
      // uses backdrop-filter, which (per CSS spec) creates a new
      // containing block and downgrades position:fixed to behave like
      // position:absolute relative to the sidebar — pushing the menu
      // off-screen. A direct <body> child sees the real viewport.
      document.body.appendChild(menu);
      this._menus[name] = menu;

      this._updateLabel(name);
    }

    // Listen on document (NOT container) so option clicks bubble up
    // from the <body>-attached menus. Pills are inside container so
    // they bubble up too.
    this._onDocClickDelegate = (e) => this._onContainerClick(e);
    this._onDocKeyDownDelegate = (e) => this._onContainerKeyDown(e);
    document.addEventListener('click', this._onDocClickDelegate);
    document.addEventListener('keydown', this._onDocKeyDownDelegate);
  }

  _updateLabel(name) {
    const pill = this.container.querySelector(`.setting-pill[data-setting="${name}"]`);
    if (!pill) return;
    const lbl = pill.querySelector('.pill-label');
    const v = this.values[name];
    const disp = (DISPLAY[name] && DISPLAY[name][v]) || v;
    lbl.textContent = `${name}: ${disp}`;
    pill.classList.toggle('is-default', this._defaultFor(name) === v);
    pill.setAttribute('aria-label', `${name} setting, current value: ${disp}`);

    const menu = this._menus?.[name];
    if (menu) {
      const options = menu.querySelectorAll('.setting-option');
      options.forEach((opt) => {
        opt.setAttribute('aria-selected', opt.dataset.value === v ? 'true' : 'false');
      });
    }
  }

  _onContainerClick(e) {
    const pill = e.target.closest('.setting-pill');
    if (pill) {
      const name = pill.dataset.setting;
      this._toggleMenu(name, pill);
      return;
    }
    const opt = e.target.closest('.setting-option');
    if (opt) {
      const menu = opt.closest('.setting-menu');
      const name = menu.dataset.menu;
      this.set(name, opt.dataset.value);
      this._closeAllMenus();
    }
  }

  _toggleMenu(name, pill) {
    const wasOpen = pill.classList.contains('open');
    this._closeAllMenus();
    if (!wasOpen) {
      pill.classList.add('open');
      pill.setAttribute('aria-expanded', 'true');
      const menu = this._menus[name];
      if (menu) {
        this._positionMenu(menu, pill);
        menu.classList.add('open');
      }
    }
  }

  _openMenu(name, pill) {
    this._closeAllMenus();
    pill.classList.add('open');
    pill.setAttribute('aria-expanded', 'true');
    const menu = this._menus[name];
    if (menu) {
      this._positionMenu(menu, pill);
      menu.classList.add('open');
      // Focus the first option (or the current value)
      const opts = menu.querySelectorAll('.setting-option');
      const selected = menu.querySelector('.setting-option[aria-selected="true"]') || opts[0];
      if (selected) selected.focus();
    }
  }

  /**
   * Position a menu directly under its pill, with viewport-aware
   * collision handling (flip up if no room below; flip left if at
   * right edge).  The menu is position:fixed, so we use the pill's
   * getBoundingClientRect() to compute absolute viewport coords.
   */
  _positionMenu(menu, pill) {
    // Reset first so we measure the menu's natural width
    menu.style.top = '0px';
    menu.style.left = '0px';
    menu.style.right = '';

    const pillRect = pill.getBoundingClientRect();
    const menuRect = menu.getBoundingClientRect();
    const gap = 4;
    const margin = 8;

    // Horizontal: default to pill's left, but flip right-aligned if it
    // would clip past the viewport's right edge.
    const desiredLeft = pillRect.left;
    const desiredRight = desiredLeft + menuRect.width;
    if (desiredRight > window.innerWidth - margin) {
      // Right-align: place menu's right edge at pill's right edge
      menu.style.left = 'auto';
      menu.style.right = `${window.innerWidth - pillRect.right}px`;
    } else {
      menu.style.left = `${desiredLeft}px`;
      menu.style.right = 'auto';
    }

    // Vertical: default to below pill, but flip above if no room below.
    const spaceBelow = window.innerHeight - pillRect.bottom;
    if (spaceBelow < menuRect.height + gap + margin) {
      // Flip up
      menu.style.top = `${Math.max(margin, pillRect.top - menuRect.height - gap)}px`;
    } else {
      menu.style.top = `${pillRect.bottom + gap}px`;
    }
  }

  _closeAllMenus() {
    this.container.querySelectorAll('.setting-pill.open').forEach((p) => {
      p.classList.remove('open');
      p.setAttribute('aria-expanded', 'false');
    });
    for (const menu of Object.values(this._menus || {})) {
      if (menu.classList.contains('open')) {
        menu.classList.remove('open');
        // Reset inline positioning so next open is computed from scratch
        menu.style.top = '';
        menu.style.left = '';
        menu.style.right = '';
      }
    }
  }

  _onContainerKeyDown(e) {
    const pill = e.target.closest('.setting-pill');
    if (pill) {
      const name = pill.dataset.setting;
      if (e.key === 'Enter' || e.key === ' ' || e.key === 'Spacebar') {
        e.preventDefault();
        this._toggleMenu(name, pill);
        return;
      }
      if (e.key === 'ArrowDown') {
        e.preventDefault();
        this._openMenu(name, pill);
        this._focusOption(name, 0);
        return;
      }
      if (e.key === 'Escape') {
        if (pill.classList.contains('open')) {
          e.preventDefault();
          this._closeAllMenus();
        }
        return;
      }
      return;
    }

    const opt = e.target.closest('.setting-option');
    if (opt) {
      const menu = opt.closest('.setting-menu');
      const name = menu.dataset.menu;
      const options = Array.from(menu.querySelectorAll('.setting-option'));
      const currentIndex = options.indexOf(opt);

      if (e.key === 'ArrowDown') {
        e.preventDefault();
        const nextIndex = currentIndex < options.length - 1 ? currentIndex + 1 : 0;
        this._focusOption(name, nextIndex);
        return;
      }
      if (e.key === 'ArrowUp') {
        e.preventDefault();
        const prevIndex = currentIndex > 0 ? currentIndex - 1 : options.length - 1;
        this._focusOption(name, prevIndex);
        return;
      }
      if (e.key === 'Enter' || e.key === ' ' || e.key === 'Spacebar') {
        e.preventDefault();
        this.set(name, opt.dataset.value);
        this._closeAllMenus();
        const pillEl = this.container.querySelector(`.setting-pill[data-setting="${name}"]`);
        if (pillEl) pillEl.focus();
        return;
      }
      if (e.key === 'Escape') {
        e.preventDefault();
        this._closeAllMenus();
        const pillEl = this.container.querySelector(`.setting-pill[data-setting="${name}"]`);
        if (pillEl) pillEl.focus();
        return;
      }
      if (e.key === 'Tab') {
        this._closeAllMenus();
        return;
      }
    }
  }

  _focusOption(name, index) {
    const menu = this.container.querySelector(`.setting-menu[data-menu="${name}"]`);
    if (!menu) return;
    const options = menu.querySelectorAll('.setting-option');
    if (options.length === 0) return;
    const clamped = (index + options.length) % options.length;
    const opt = options[clamped];
    opt.focus();
    this.set(name, opt.dataset.value);
  }

  _bindGlobal() {
    this._onDocClick = (e) => {
      if (!this.container.contains(e.target)) this._closeAllMenus();
    };
    document.addEventListener('click', this._onDocClick);
  }

  _defaultFor(name) {
    return DEFAULTS[name];
  }

  _load() {
    try {
      const raw = localStorage.getItem(STORAGE_KEY);
      if (raw) {
        const parsed = JSON.parse(raw);
        return { ...DEFAULTS, ...parsed };
      }
    } catch {}
    return { ...DEFAULTS };
  }

  _save() {
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(this.values));
    } catch {}
  }

  /**
   * Inject a custom toggle button into the settings bar. Used by App
   * to add 3D-specific controls (e.g. "show edges only on selection")
   * that don't fit the dropdown model.
   *
   * @param {Object} opts
   * @param {string} opts.id - the id to assign to the button element
   * @param {string} opts.title - tooltip text and aria-label
   * @param {string} opts.icon - a single character or short emoji
   * @param {boolean} opts.active - initial on/off state
   * @param {(next: boolean) => void} opts.onChange - called with the
   *   new value when the user clicks the button
   * @param {(button: HTMLElement) => boolean} [opts.shouldShow] -
   *   optional predicate; if it returns false, the button is hidden
   *   via the `hidden` attribute
   * @returns {HTMLElement} the button element (caller can re-show
   *   it later by removing the `hidden` attribute or calling the
   *   shouldShow predicate)
   */
  addExtraButton(opts) {
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.id = opts.id;
    btn.className = 'setting-extra';
    btn.title = opts.title;
    btn.setAttribute('aria-label', opts.title);
    btn.setAttribute('aria-pressed', opts.active ? 'true' : 'false');
    btn.dataset.active = opts.active ? '1' : '0';
    btn.innerHTML = `<span class="extra-icon">${opts.icon}</span><span class="extra-label">${opts.label || ''}</span>`;
    btn.addEventListener('click', () => {
      const next = btn.dataset.active !== '1';
      btn.dataset.active = next ? '1' : '0';
      btn.setAttribute('aria-pressed', next ? 'true' : 'false');
      btn.classList.toggle('is-active', next);
      if (opts.onChange) opts.onChange(next);
    });
    if (opts.shouldShow) {
      const updater = () => {
        const visible = opts.shouldShow();
        if (visible) btn.removeAttribute('hidden');
        else btn.setAttribute('hidden', '');
      };
      this._extraUpdateFns = this._extraUpdateFns || [];
      this._extraUpdateFns.push(updater);
      updater();
    }
    this.container.appendChild(btn);
    btn.classList.toggle('is-active', !!opts.active);
    return btn;
  }

  /**
   * Re-run visibility predicates for any extra buttons. Call this
   * after the app changes modes so 3D-only controls hide / show
   * appropriately.
   */
  refreshExtras() {
    for (const fn of this._extraUpdateFns || []) fn();
  }
}
