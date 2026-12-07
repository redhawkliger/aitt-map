/**
 * The theme picker: one button that says the current base map, opening a short list of the themes, each with what it
 * is best for. The picker does not change the map itself: it calls onPick(theme), and the page swaps the style.
 *
 * @param {HTMLElement} el  an empty element inside the map container
 * @param {{themes: object[], current: string, onPick: (theme: object) => void|Promise<void>,
 *          sample?: {label: string, on: boolean, onChange: (on: boolean) => void}}} o
 *        sample: an optional switch under the list (the demo uses it for sample crash dots).
 * @returns {{set: (id: string) => void}}
 */
export function mountThemePicker(el, { themes, current, onPick, sample }) {
  const h = (tag, props = {}, ...kids) => {
    const n = Object.assign(document.createElement(tag), props);
    for (const [k, v] of Object.entries(props.attrs ?? {})) n.setAttribute(k, v);
    n.append(...kids);
    return n;
  };
  el.className = 'aitt-themes';
  let now = current;
  const name = h('strong');
  const toggle = h('button', { type: 'button', className: 'aitt-themes-toggle', attrs: { 'aria-haspopup': 'true', 'aria-expanded': 'false' } }, 'Theme: ', name);
  const list = h('div', { className: 'aitt-themes-list', hidden: true, attrs: { role: 'radiogroup', 'aria-label': 'Map theme' } });
  const open = (yes) => { list.hidden = !yes; toggle.setAttribute('aria-expanded', String(yes)); };
  const swatch = (t) => h('span', { className: 'aitt-themes-swatch', attrs: { 'aria-hidden': 'true' },
    style: `background: linear-gradient(135deg, ${t.colors.earth} 0 40%, ${t.colors.water} 40% 62%, ${t.colors.park} 62% 80%, ${t.colors['road-highway']} 80% 90%, ${t.colors.measure} 90%); border-color: ${t.colors.casing}` });
  const rows = themes.map((t) => {
    const b = h('button', { type: 'button', className: 'aitt-themes-item', attrs: { role: 'radio', 'data-theme': t.id } },
      swatch(t), h('span', { className: 'aitt-themes-text' }, h('span', { className: 'aitt-themes-name' }, t.name),
        h('span', { className: 'aitt-themes-tag' }, `Best for: ${t.bestFor}`)));
    b.addEventListener('click', async () => {
      if (t.id === now) return open(false);
      set(t.id);
      open(false);
      await onPick(t);
    });
    return b;
  });
  function set(id) {
    now = id;
    name.textContent = themes.find((t) => t.id === id)?.name ?? id;
    for (const b of rows) b.setAttribute('aria-checked', String(b.dataset.theme === id));
  }
  list.append(...rows);
  if (sample) {
    const box = h('input', { type: 'checkbox', checked: sample.on, attrs: { role: 'switch', 'aria-label': sample.label } });
    box.addEventListener('change', () => sample.onChange(box.checked));
    list.append(h('label', { className: 'aitt-themes-sample' }, box, sample.label));
  }
  toggle.addEventListener('click', () => open(list.hidden));
  el.addEventListener('keydown', (e) => { if (e.key === 'Escape') { open(false); toggle.focus(); } });
  el.append(list, toggle);
  set(now);
  return { set };
}
