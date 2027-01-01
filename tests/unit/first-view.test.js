import { describe, it, expect } from 'vitest';
import { viewFromHash } from '../../src/index.js';

describe('the view a shared link opens at', () => {
  it('reads #zoom/lat/lon, with or without bearing and pitch', () => {
    expect(viewFromHash('#13/34.05/-118.25')).toEqual({ center: [-118.25, 34.05], zoom: 13 });
    expect(viewFromHash('#13.5/34.05/-118.25/20/45')).toEqual({ center: [-118.25, 34.05], zoom: 13.5 });
  });
  it('is null when the address has no view', () => {
    for (const h of ['', '#', undefined, '#about', '#13/34.05', '#13//-118', '#13/x/-118', '#13/134/-118']) expect(viewFromHash(h), String(h)).toBeNull();
  });
});
