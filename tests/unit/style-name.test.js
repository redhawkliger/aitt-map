import { it, expect } from 'vitest';
import { setBasemapStyle } from '../../src/index.js';

it('the new style is named before it is put on: "style.load" can fire inside setStyle', () => {
  const container = { dataset: { mapVariant: 'day' } };
  let during;
  const map = { getContainer: () => container, setStyle: () => { during = container.dataset.mapVariant; }, fire() {}, on() {}, once() {}, getLayer: () => null, getSource: () => null, getStyle: () => ({ layers: [], sources: {} }) };
  setBasemapStyle(map, { version: 8, layers: [], sources: {} }, 'topo');
  expect(during).toBe('topo');
});
