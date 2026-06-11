export class Legend {
  constructor({ container, items, onToggle, onToggleAll }) {
    this.container = container;
    this.items = [...items].sort((a, b) => a.cid - b.cid);
    this.onToggle = onToggle;
    this.onToggleAll = onToggleAll;
    this.itemMap = new Map();

    this.render();
  }

  render() {
    this.container.innerHTML = '';
    this.container.id = 'legend-section';

    const header = document.createElement('div');
    header.className = 'legend-header';
    header.textContent = 'Communities';
    this.container.appendChild(header);

    const controls = document.createElement('div');
    controls.className = 'legend-controls';
    const selectAllLabel = document.createElement('label');
    this.selectAllCheckbox = document.createElement('input');
    this.selectAllCheckbox.type = 'checkbox';
    this.selectAllCheckbox.id = 'select-all-cb';
    this.selectAllCheckbox.checked = true;
    this.selectAllCheckbox.addEventListener('change', () => {
      this.onToggleAll(this.selectAllCheckbox.checked);
    });
    selectAllLabel.appendChild(this.selectAllCheckbox);
    selectAllLabel.appendChild(document.createTextNode(' Select All'));
    controls.appendChild(selectAllLabel);
    this.container.appendChild(controls);

    this.list = document.createElement('div');
    this.list.className = 'legend-list';
    this.container.appendChild(this.list);

    for (const item of this.items) {
      this._renderItem(item);
    }

    this._updateSelectAllState();
  }

  _renderItem(item) {
    const row = document.createElement('div');
    row.className = 'legend-item';
    row.dataset.cid = item.cid;

    const cb = document.createElement('input');
    cb.type = 'checkbox';
    cb.className = 'legend-item-checkbox';
    cb.checked = true;
    cb.addEventListener('change', () => {
      this._setItemDimmed(row, !cb.checked);
      this.onToggle(item.cid, cb.checked);
      this._updateSelectAllState();
    });

    const dot = document.createElement('span');
    dot.className = 'legend-dot';
    dot.style.backgroundColor = item.color;

    const label = document.createElement('span');
    label.className = 'legend-label';
    label.textContent = item.label;

    const count = document.createElement('span');
    count.className = 'legend-count';
    count.textContent = item.count;

    row.appendChild(cb);
    row.appendChild(dot);
    row.appendChild(label);
    row.appendChild(count);

    row.addEventListener('click', (e) => {
      if (e.target !== cb) {
        cb.checked = !cb.checked;
        cb.dispatchEvent(new Event('change'));
      }
    });

    this.list.appendChild(row);
    this.itemMap.set(item.cid, { row, cb });
  }

  _setItemDimmed(row, dimmed) {
    row.classList.toggle('dimmed', dimmed);
  }

  _updateSelectAllState() {
    const checkboxes = Array.from(this.list.querySelectorAll('.legend-item-checkbox'));
    const checkedCount = checkboxes.filter((cb) => cb.checked).length;
    const total = checkboxes.length;

    if (checkedCount === 0) {
      this.selectAllCheckbox.checked = false;
      this.selectAllCheckbox.indeterminate = false;
    } else if (checkedCount === total) {
      this.selectAllCheckbox.checked = true;
      this.selectAllCheckbox.indeterminate = false;
    } else {
      this.selectAllCheckbox.checked = false;
      this.selectAllCheckbox.indeterminate = true;
    }
  }

  updateItem(cid, checked) {
    const entry = this.itemMap.get(cid);
    if (!entry) return;
    const { row, cb } = entry;
    if (cb.checked !== checked) {
      cb.checked = checked;
      this._setItemDimmed(row, !checked);
      this._updateSelectAllState();
    }
  }

  setAll(checked) {
    for (const { cb, row } of this.itemMap.values()) {
      cb.checked = checked;
      this._setItemDimmed(row, !checked);
    }
    this.selectAllCheckbox.checked = checked;
    this.selectAllCheckbox.indeterminate = false;
  }
}
