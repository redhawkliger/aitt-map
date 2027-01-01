import { listLayers, setLayerVisible, setLayerOpacity, setLayerFade, setBasemapVariant, basemapVariant, removeDataLayer } from './registry.js';
import { VARIANTS } from '../style/build.js';

const GROUP_NAMES = { basemap: 'Basemap', imagery: 'Imagery', data: 'Data' };
const VARIANT_NAMES = { night: 'Night', day: 'Day', plan: 'Plan', neon: 'Neon', matrix: 'Matrix', ember: 'Ember', cyber: 'Cyber', report: 'Report' };

function h(tag, attrs = {}, ...kids) {
  const el = document.createElement(tag);
  for (const [k, v] of Object.entries(attrs)) {
    if (k.startsWith('on')) el.addEventListener(k.slice(2), v);
    else if (v === true) el.setAttribute(k, '');
    else if (v !== false && v !== undefined) el.setAttribute(k, v);
  }
  el.append(...kids);
  return el;
}

/**
 * One panel for the map: the style and every registered layer, grouped, each with a switch and,
 * while on, an opacity slider. Below 640 px wide it folds into a "Layers" button.
 * @param {import('maplibre-gl').Map} map
 * @param {HTMLElement} el  where the panel goes (usually a child of the map container)
 * @param {{footer?: HTMLElement}} [opts]  footer: something of your own under the layers (e.g. mountImport's box)
 */
export function mountLayerPanel(map, el, { footer } = {}) {
  el.classList.add('aitt-layer-panel');
  const toggle = h('button', { type: 'button', class: 'aitt-layer-toggle', 'aria-expanded': 'false',
    onclick: () => {
      const open = el.classList.toggle('is-open');
      toggle.setAttribute('aria-expanded', String(open));
    } }, 'Layers');
  const body = h('div', { class: 'aitt-layer-body' });
  el.replaceChildren(toggle, body);

  // While a layer is on: its opacity, and for photos a fade that lightens them into a quiet report backdrop.
  const slider = (l, key, label, value, set) => h('label', { class: 'aitt-slider' },
    h('span', { class: 'aitt-slider-name' }, label),
    h('input', { type: 'range', min: '0', max: '1', step: '0.05', value: String(value), class: 'aitt-opacity',
      'aria-label': `${l.name} ${label.toLowerCase()}`, 'data-focus': `${key}:${l.id}`,
      oninput: (e) => set(map, l.id, Number(e.target.value)) }));
  const sliders = (l) => [
    slider(l, 'opacity', 'Opacity', l.opacity, setLayerOpacity),
    ...(l.fade !== undefined ? [slider(l, 'fade', 'Fade for reports', l.fade, setLayerFade)] : []),
  ];

  function render() {
    const kids = [];
    const variant = basemapVariant(map);
    if (variant) {
      kids.push(h('div', { class: 'aitt-layer-group', role: 'radiogroup', 'aria-label': 'Map style' },
        h('div', { class: 'aitt-layer-group-name' }, 'Style'),
        h('div', { class: 'aitt-seg' }, ...VARIANTS.map((v) => h('button', {
          type: 'button', role: 'radio', 'aria-checked': String(v === variant), class: 'aitt-seg-btn', 'data-focus': `variant:${v}`,
          onclick: () => { if (v !== basemapVariant(map)) setBasemapVariant(map, v); },
        }, VARIANT_NAMES[v])))));
    }
    const layers = listLayers(map);
    for (const g of Object.keys(GROUP_NAMES)) {
      const rows = layers.filter((l) => l.group === g);
      if (!rows.length) continue;
      kids.push(h('div', { class: 'aitt-layer-group' },
        h('div', { class: 'aitt-layer-group-name' }, GROUP_NAMES[g]),
        ...rows.map((l) => h('div', { class: 'aitt-layer-row' },
          h('label', { class: 'aitt-layer-line' },
            h('span', { class: 'aitt-layer-name', title: l.name }, l.name),
            ...(l.removable ? [h('button', { type: 'button', class: 'aitt-layer-remove', 'aria-label': `Remove ${l.name}`, title: 'Remove', 'data-focus': `remove:${l.id}`,
              onclick: (e) => { e.preventDefault(); removeDataLayer(map, l.id); } }, '×')] : []),
            h('input', { type: 'checkbox', role: 'switch', class: 'aitt-switch', 'aria-label': l.name, checked: l.visible, 'data-focus': `switch:${l.id}`,
              onchange: (e) => setLayerVisible(map, l.id, e.target.checked) })),
          ...(l.visible ? sliders(l) : [])))));
    }
    // Keep the slider being dragged: only rebuild when the set of rows or their on/off state changes.
    const key = JSON.stringify([variant, layers.map((l) => [l.id, l.visible])]);
    if (key !== body.dataset.key) {
      // Keyboard and screen-reader users keep their place: refocus the same control after the rebuild.
      const had = body.contains(document.activeElement) ? document.activeElement : null;
      body.dataset.key = key;
      body.replaceChildren(...kids, ...(footer ? [footer] : []));
      if (had) {
        const same = body.contains(had) ? had : had.dataset.focus && body.querySelector(`[data-focus="${CSS.escape(had.dataset.focus)}"]`);
        // The control is gone (its layer was removed): stay in the panel, but not on another remove button, which a
        // held Enter key would press too.
        (same || [...body.querySelectorAll('.aitt-switch')].at(-1) || footer?.querySelector('button, input:not([hidden]), select, a[href]') || toggle).focus();
      }
    }
  }
  map.on('aitt:layers', render);
  render();
}
