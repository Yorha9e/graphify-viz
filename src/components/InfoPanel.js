import { animateInfoPanelReplace } from '../lib/gsapAnimations.js';

function escapeHtml(str) {
  if (typeof str !== 'string') return String(str);
  return str
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#039;');
}

export class InfoPanel {
  constructor({ container, onNeighborClick }) {
    this.container = container;
    this.onNeighborClick = onNeighborClick;

    this.container.innerHTML = `
      <div class="info-header">Node Info</div>
      <div class="info-body">
        <div class="info-empty">Click a node to inspect it</div>
      </div>
    `;

    this.body = this.container.querySelector('.info-body');
  }

  show(node, neighbors) {
    const neighborsHtml = neighbors.length
      ? neighbors
          .map(
            (n) => `
          <button class="neighbor-tag" data-id="${escapeHtml(n.id)}">
            <span class="neighbor-tag-dot" style="background:${escapeHtml(n.color?.background || '#999')}"></span>
            ${escapeHtml(n.label)}
          </button>
        `
          )
          .join('')
      : '<div class="info-empty">No neighbors</div>';

    const html = `
      <div class="info-field">
        <span class="info-field-label">Label</span>
        <span class="info-field-value"><strong>${escapeHtml(node.label)}</strong></span>
      </div>
      <div class="info-field">
        <span class="info-field-label">Type</span>
        <span class="info-field-value">${escapeHtml(node.fileType)}</span>
      </div>
      <div class="info-field">
        <span class="info-field-label">Community</span>
        <span class="info-field-value">${escapeHtml(node.communityName)}</span>
      </div>
      <div class="info-field">
        <span class="info-field-label">Source file</span>
        <span class="info-field-value mono">${escapeHtml(node.sourceFile)}</span>
      </div>
      <div class="info-field">
        <span class="info-field-label">Degree</span>
        <span class="info-field-value mono">${escapeHtml(node.degree)}</span>
      </div>
      <div class="info-neighbors">
        <div class="info-field-label">Neighbors</div>
        ${neighborsHtml}
      </div>
    `;

    this.body.innerHTML = html;

    // Wire up neighbor clicks
    this.body.querySelectorAll('.neighbor-tag').forEach((btn) => {
      btn.addEventListener('click', () => {
        const id = btn.getAttribute('data-id');
        if (this.onNeighborClick) this.onNeighborClick(id);
      });
    });

    // Animate replacement
    try {
      animateInfoPanelReplace(this.body);
    } catch {
      // animation import failed or threw — ignore
    }
  }

  clear() {
    this.body.innerHTML = `<div class="info-empty">Click a node to inspect it</div>`;
  }
}
