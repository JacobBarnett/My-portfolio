/* Web copy only: the manuals are not published, so links to them become plain text. */
(function () {
  function unlink() {
    document.querySelectorAll('a[href*="manuals/"]').forEach(function (a) {
      a.removeAttribute('href');
      a.title = 'Manual not published online';
    });
  }
  new MutationObserver(unlink).observe(document.documentElement, { childList: true, subtree: true });
  unlink();
})();
