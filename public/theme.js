// Run before styles/app startup to avoid a light flash on dark-theme reloads.
// Keep the preference key and values in sync with src/lib/theme.tsx.
(() => {
  let preference = "system";
  try {
    const saved = localStorage.getItem("threadline:theme");
    if (saved === "light" || saved === "dark") preference = saved;
  } catch { /* Storage may be blocked; follow the device preference. */ }
  const theme = preference === "system"
    ? (matchMedia("(prefers-color-scheme: dark)").matches ? "dark" : "light")
    : preference;
  document.documentElement.dataset.theme = theme;
  document.documentElement.style.colorScheme = theme;
})();
