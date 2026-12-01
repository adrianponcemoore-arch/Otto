// Build used for the hosted copy in after-hours/play/: assets are not copied,
// the game loads them from ../public/ (already in the repo).
import base from './vite.config.js';
export default { ...base, build: { ...base.build, copyPublicDir: false } };
