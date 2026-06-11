export class ContextMenu {
  constructor({ onExplain, onFocus, onHide, onHighlightNeighbors }) {
    this.el = document.createElement('div');
    this.el.className = 'context-menu';
    this.el.style.display = 'none';
    // Stop right-click inside the menu from being treated as outside-click
    this.el.addEventListener('contextmenu', (e) => e.stopPropagation());
    this.el.addEventListener('mousedown', (e) => e.stopPropagation());
    document.body.appendChild(this.el);

    this.onExplain = onExplain;
    this.onFocus = onFocus;
    this.onHide = onHide;
    this.onHighlightNeighbors = onHighlightNeighbors;

    this.currentNodeId = null;
    this._boundDocClick = (e) => this._onDocClick(e);
    // Listen only for left-click outside; do NOT listen for contextmenu here,
    // because that fires on every right-click and would close the menu the
    // moment vis-network dispatches its own contextmenu handler.
    document.addEventListener('click', this._boundDocClick, true);
  }

  show(nodeId, x, y) {
    this.currentNodeId = nodeId;
    this.el.innerHTML = `
      <div class="ctx-item" data-action="focus">
        <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><circle cx="12" cy="12" r="10"/><circle cx="12" cy="12" r="3"/></svg>
        Focus Node
      </div>
      <div class="ctx-item" data-action="explain">
        <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><circle cx="12" cy="12" r="10"/><path d="M9.09 9a3 3 0 0 1 5.83 1c0 2-3 3-3 3"/><line x1="12" y1="17" x2="12.01" y2="17"/></svg>
        Explain Node
      </div>
      <div class="ctx-item" data-action="neighbors">
        <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><circle cx="18" cy="5" r="3"/><circle cx="6" cy="12" r="3"/><circle cx="18" cy="19" r="3"/><line x1="8.59" y1="13.51" x2="15.42" y2="17.49"/><line x1="15.41" y1="6.51" x2="8.59" y2="10.49"/></svg>
        Highlight Neighbors
      </div>
      <div class="ctx-divider"></div>
      <div class="ctx-item ctx-danger" data-action="hide">
        <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><circle cx="12" cy="12" r="10"/><line x1="15" y1="9" x2="9" y2="15"/><line x1="9" y1="9" x2="15" y2="15"/></svg>
        Hide Node
      </div>
    `;

    this.el.querySelectorAll('.ctx-item').forEach((item) => {
      item.addEventListener('click', (e) => {
        e.stopPropagation();
        const action = item.dataset.action;
        this._invoke(action);
        this.hide();
      });
    });

    // Position with viewport boundary check
    const rect = this.el.getBoundingClientRect();
    const vw = window.innerWidth;
    const vh = window.innerHeight;
    let px = x;
    let py = y;
    if (px + 180 > vw) px = vw - 190;
    if (py + 160 > vh) py = vh - 170;

    this.el.style.left = `${px}px`;
    this.el.style.top = `${py}px`;
    this.el.style.display = 'block';
    this.el.style.opacity = '0';
    this.el.style.transform = 'scale(0.96)';

    requestAnimationFrame(() => {
      this.el.style.opacity = '1';
      this.el.style.transform = 'scale(1)';
    });
  }

  hide() {
    this.el.style.opacity = '0';
    this.el.style.transform = 'scale(0.96)';
    setTimeout(() => {
      this.el.style.display = 'none';
      this.currentNodeId = null;
    }, 150);
  }

  _invoke(action) {
    if (!this.currentNodeId) return;
    switch (action) {
      case 'focus':
        if (this.onFocus) this.onFocus(this.currentNodeId);
        break;
      case 'explain':
        if (this.onExplain) this.onExplain(this.currentNodeId);
        break;
      case 'neighbors':
        if (this.onHighlightNeighbors) this.onHighlightNeighbors(this.currentNodeId);
        break;
      case 'hide':
        if (this.onHide) this.onHide(this.currentNodeId);
        break;
    }
  }

  _onDocClick(e) {
    if (!this.el.contains(e.target)) {
      this.hide();
    }
  }

  destroy() {
    document.removeEventListener('click', this._boundDocClick, true);
    this.el.remove();
  }
}
