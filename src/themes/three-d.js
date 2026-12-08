import { THEMES } from '../style/theme.js';

/** The 3D theme's entry for a picker: Day's colours, its own name. The theme itself is in a separate file (load3D). */
export const THEME_3D = { ...THEMES[0], id: '3d', name: '3D', bestFor: 'Site context and presentations', dataVariant: 'day' };
/** Fetch the 3D theme's code. Call it when 3D is picked: nothing of it is loaded before. */
export const load3D = () => import('../three-d/index.js');
