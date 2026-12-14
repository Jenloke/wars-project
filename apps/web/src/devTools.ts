/**
 * True where developer tools are built in: the frame overlay (backquote key) and
 * the showcase map. That is the dev server, and production builds made in
 * profile mode (`vite build --mode profile`, which reads `.env.profile`), so
 * frame rate and memory can be measured on a real build. A normal production
 * build leaves them out: Vite replaces both values when it builds, so this is a
 * constant and the tools are dropped as dead code.
 */
export const DEV_TOOLS: boolean = import.meta.env.DEV || import.meta.env.VITE_DEV_TOOLS === '1';
