(() => {
  const page = document.documentElement;
  const themeColor = document.querySelector('meta[name="theme-color"]');

  function preferredTheme() {
    try {
      const saved = localStorage.getItem('theme');
      if (saved === 'light' || saved === 'dark') return saved;
    } catch {
      // Storage can be disabled while the system preference is still available.
    }
    return matchMedia('(prefers-color-scheme: dark)').matches ? 'dark' : 'light';
  }

  function applyTheme(theme) {
    page.dataset.theme = theme;
    themeColor.content = theme === 'dark' ? '#0b0c0e' : '#f4f5f4';
  }

  // Set the colors before the browser paints the page.
  applyTheme(preferredTheme());

  document.addEventListener('DOMContentLoaded', () => {
    const button = document.querySelector('.theme-toggle');

    function updateButton() {
      const theme = page.dataset.theme;
      button.setAttribute('aria-pressed', String(theme === 'dark'));
      button.title = theme === 'dark' ? 'Switch to light mode' : 'Switch to dark mode';
    }

    function switchTheme() {
      const theme = page.dataset.theme === 'dark' ? 'light' : 'dark';
      applyTheme(theme);
      updateButton();
      try {
        localStorage.setItem('theme', theme);
      } catch {
        // The selection still applies for this page.
      }
    }

    updateButton();
    button.addEventListener('click', switchTheme);
    document.querySelector('.invert')?.addEventListener('click', switchTheme);

    window.addEventListener('pageshow', event => {
      if (event.persisted) {
        applyTheme(preferredTheme());
        updateButton();
      }
    });
  });
})();
