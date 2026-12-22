export const THEME_STORAGE_KEY = "atlas.theme.v1";
export const DARK_QUERY = "(prefers-color-scheme: dark)";

/** Runs before first paint so a dark preference never flashes the light paper. */
export const THEME_BOOT_SCRIPT = `(function(){try{var t="system";var raw=localStorage.getItem("${THEME_STORAGE_KEY}");if(raw){var s=JSON.parse(raw);if(s&&s.state&&(s.state.theme==="light"||s.state.theme==="dark"||s.state.theme==="system"))t=s.state.theme;}var d=t==="dark"||(t==="system"&&window.matchMedia("${DARK_QUERY}").matches);var r=document.documentElement;if(d)r.classList.add("dark");r.style.colorScheme=d?"dark":"light";}catch(e){}})();`;
