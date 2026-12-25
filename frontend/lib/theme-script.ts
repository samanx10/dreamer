/**
 * Runs inline in <head> before first paint (see app/layout.tsx): sets the
 * theme and the remembered sidebar width so neither flashes. Only app
 * routes (/dashboard, /project, /new) follow the stored preference; setup,
 * docs and sign-in pages are designed dark and always stay dark.
 *
 * Kept free of imports so the root (server) layout can use it, and kept in
 * sync with lib/theme.ts (storage key, route test, resolution rules).
 */
export const THEME_STORAGE_KEY = "dreamer-theme";

export const SIDEBAR_STORAGE_KEY = "dreamer-sidebar";

export const APP_ROUTE_PATTERN_SOURCE = "^/(dashboard|project|new)(/|$)";

export const THEME_INIT_SCRIPT = `(function(){try{var d=document.documentElement;if(!new RegExp(${JSON.stringify(
  APP_ROUTE_PATTERN_SOURCE,
)}).test(location.pathname))return;d.setAttribute("data-app","");var p=localStorage.getItem(${JSON.stringify(
  THEME_STORAGE_KEY,
)});if(p==="system")p=matchMedia("(prefers-color-scheme: light)").matches?"light":"dark";if(p!=="light")p="dark";d.setAttribute("data-theme",p);if(localStorage.getItem(${JSON.stringify(
  SIDEBAR_STORAGE_KEY,
)})==="collapsed")d.setAttribute("data-sidebar","collapsed")}catch(e){}})();`;
