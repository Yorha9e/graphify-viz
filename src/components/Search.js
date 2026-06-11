import { animateSearchResults } from '../lib/gsapAnimations.js';

export class Search {
  constructor({ container, nodes, onSelect, debounceMs = 0 }) {
    this.nodes = nodes;
    this.onSelect = onSelect;
    this.container = container;
    this.debounceMs = debounceMs;
    this.render();
  }

  render() {
    this.container.innerHTML = `
      <div class="search-input-wrap">
        <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">
          <circle cx="11" cy="11" r="8"/><path d="m21 21-4.3-4.3"/>
        </svg>
        <input id="search-input" type="text" placeholder="Search nodes..." autocomplete="off" />
      </div>
      <div id="search-results" class="search-results"></div>
    `;

    this.input = this.container.querySelector('#search-input');
    this.results = this.container.querySelector('#search-results');
    this._debounceTimer = null;

    this.input.addEventListener('input', () => this.onInput());
    this.input.addEventListener('keydown', (e) => this.onKeydown(e));
    document.addEventListener('click', (e) => {
      if (!this.container.contains(e.target)) this.hideResults();
    });
  }

  onInput() {
    if (this._debounceTimer) clearTimeout(this._debounceTimer);
    if (this.debounceMs > 0) {
      this._debounceTimer = setTimeout(() => this._runSearch(), this.debounceMs);
    } else {
      this._runSearch();
    }
  }

  _runSearch() {
    const q = this.input.value.toLowerCase().trim();
    if (!q) {
      this.hideResults();
      return;
    }

    const matches = this.nodes
      .filter((n) => n.label.toLowerCase().includes(q))
      .slice(0, 20);

    if (!matches.length) {
      this.hideResults();
      return;
    }

    this.renderResults(matches);
    animateSearchResults(this.results);
  }

  renderResults(matches) {
    this.results.innerHTML = matches
      .map(
        (n, i) => `
      <div class="search-item" data-id="${n.id}" data-index="${i}"
           style="border-left-color:${n.color.background}">
        <span class="search-item-dot" style="background:${n.color.background}"></span>
        <span class="search-item-label">${escapeHtml(n.label)}</span>
        <span class="search-item-meta">${n.fileType || 'node'}</span>
      </div>
    `
      )
      .join('');

    this.results.classList.add('active');
    this.items = Array.from(this.results.querySelectorAll('.search-item'));
    this.focusedIndex = -1;

    this.items.forEach((item) => {
      item.addEventListener('click', () => {
        this.onSelect(item.dataset.id);
        this.hideResults();
        this.input.value = '';
      });
    });
  }

  onKeydown(e) {
    if (!this.items || !this.items.length) return;
    if (e.key === 'ArrowDown') {
      e.preventDefault();
      this.focusedIndex = Math.min(this.focusedIndex + 1, this.items.length - 1);
      this.updateFocus();
    } else if (e.key === 'ArrowUp') {
      e.preventDefault();
      this.focusedIndex = Math.max(this.focusedIndex - 1, -1);
      this.updateFocus();
    } else if (e.key === 'Enter') {
      e.preventDefault();
      if (this.focusedIndex >= 0) {
        this.onSelect(this.items[this.focusedIndex].dataset.id);
        this.hideResults();
        this.input.value = '';
      } else if (this.items[0]) {
        this.onSelect(this.items[0].dataset.id);
        this.hideResults();
        this.input.value = '';
      }
    } else if (e.key === 'Escape') {
      this.hideResults();
    }
  }

  updateFocus() {
    this.items.forEach((item, i) => {
      item.classList.toggle('focused', i === this.focusedIndex);
    });
    if (this.focusedIndex >= 0) {
      this.items[this.focusedIndex].scrollIntoView({ block: 'nearest' });
    }
  }

  hideResults() {
    this.results.classList.remove('active');
    this.items = null;
    this.focusedIndex = -1;
  }
}

function escapeHtml(text) {
  const div = document.createElement('div');
  div.textContent = text;
  return div.innerHTML;
}
