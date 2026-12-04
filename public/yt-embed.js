// Doubleskull Tales: click-to-load YouTube player.
// Markup: <a class="yt-embed" data-yt="VIDEO_ID" href="https://www.youtube.com/watch?v=VIDEO_ID">...poster...</a>
// Nothing is loaded from YouTube until the visitor clicks. Without JavaScript the link simply opens YouTube.
(function () {
  function play(e) {
    var a = e.currentTarget;
    var id = a.getAttribute('data-yt');
    if (!/^[A-Za-z0-9_-]{6,20}$/.test(id || '')) return;
    e.preventDefault();
    var box = document.createElement('div');
    box.className = 'yt-embed yt-live';
    var f = document.createElement('iframe');
    f.src = 'https://www.youtube-nocookie.com/embed/' + id + '?autoplay=1&rel=0';
    f.title = a.getAttribute('data-title') || 'YouTube video';
    f.allow = 'autoplay; encrypted-media; picture-in-picture; fullscreen';
    f.allowFullscreen = true;
    f.referrerPolicy = 'strict-origin-when-cross-origin';
    box.appendChild(f);
    a.replaceWith(box);
  }
  function init() {
    document.querySelectorAll('a.yt-embed[data-yt]').forEach(function (a) { a.addEventListener('click', play); });
  }
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', init); else init();
})();
