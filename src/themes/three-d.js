/**
 * Fetch the 3D view's code (raised buildings, real ground). Call it when the 3D button is pressed: nothing of it is
 * loaded before. 3D is a view of a theme, not a theme of its own: for now it is offered on Day only.
 */
export const load3D = () => import('../three-d/index.js');
/** Themes that offer the 3D button. */
export const THEMES_WITH_3D = ['day'];
