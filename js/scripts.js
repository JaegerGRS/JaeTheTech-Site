/* ═══════════════════════════════════════════════════════════
   JaeTheTech.com — Scripts
   Navigation, tabs, channel links, Twitch embed, GitHub repos.
   Requires js/config.js to be loaded first.
   ═══════════════════════════════════════════════════════════ */

(function () {
  'use strict';

  var CFG = window.JTT_CONFIG || {};

  /* ── 0. Scroll bar along the top of the page ──────────── */
  (function () {
    var bar = document.createElement('div');
    bar.className = 'scroll-bar';
    bar.setAttribute('aria-hidden', 'true');
    document.body.insertBefore(bar, document.body.firstChild);
    var queued = false;
    function draw() {
      queued = false;
      var room = document.documentElement.scrollHeight - window.innerHeight;
      bar.style.transform = 'scaleX(' + (room > 0 ? Math.min(1, window.scrollY / room) : 0) + ')';
    }
    function queue() { if (!queued) { queued = true; requestAnimationFrame(draw); } }
    window.addEventListener('scroll', queue, { passive: true });
    window.addEventListener('resize', queue);
    draw();
  })();

  /* ── 1. Channel links from config ─────────────────────── */
  var channelMap = {
    gamingTwitch:    CFG.gaming && CFG.gaming.twitchUrl,
    gamingSchedule:  CFG.gaming && CFG.gaming.twitchSchedule,
    shootersTwitch:  CFG.shooters && CFG.shooters.twitchUrl,
    shootersSchedule:CFG.shooters && CFG.shooters.twitchSchedule,
    shootersYoutube: CFG.shooters && CFG.shooters.youtubeUrl,
    githubProfile:   CFG.githubProfileUrl,
    githubPersonal:  CFG.githubPersonalAiUrl
  };
  document.querySelectorAll("[data-jtt]").forEach(function (el) {
    var url = channelMap[el.getAttribute("data-jtt")];
    if (url) el.setAttribute("href", url);
  });

  /* ── 2. Mobile nav (keyboard + ARIA) ──────────────────── */
  var toggle = document.querySelector('.nav-toggle');
  var links  = document.querySelector('.nav-links');

  function setMenu(open) {
    if (!toggle || !links) return;
    links.classList.toggle('open', open);
    toggle.setAttribute('aria-expanded', open ? 'true' : 'false');
    toggle.setAttribute('aria-label', open ? 'Close menu' : 'Open menu');
  }

  if (toggle && links) {
    toggle.addEventListener('click', function () {
      setMenu(!links.classList.contains('open'));
    });
    links.querySelectorAll('a').forEach(function (a) {
      a.addEventListener('click', function () { setMenu(false); });
    });
    document.addEventListener('keydown', function (e) {
      if (e.key === 'Escape' && links.classList.contains('open')) {
        setMenu(false);
        toggle.focus();
      }
    });
    /* Close when the viewport grows back to desktop */
    window.matchMedia('(min-width: 900px)').addEventListener('change', function (mq) {
      if (mq.matches) setMenu(false);
    });
  }

  /* ── 3. Auth-aware nav: show Dashboard if logged in ───── */
  (function () {
    try {
      var data = JSON.parse(sessionStorage.getItem('jtt_auth'));
      if (!data || !data.token) return;
      var elapsed = Date.now() - data.ts;
      if (elapsed > data.ttl) return; /* expired */

      var navLinks = document.querySelector('.nav-links');
      if (!navLinks) return;

      /* Replace "Login" with "Dashboard" */
      var loginLink = navLinks.querySelector('a[href="/login"]');
      if (loginLink) {
        loginLink.textContent = 'Dashboard';
        loginLink.href = '/dashboard';
      }
    } catch (e) {}
  })();

  /* ── 4. Tabs (platforms page) — proper tablist ────────── */
  var tabs   = Array.prototype.slice.call(document.querySelectorAll('[role="tab"][data-tab]'));
  var panels = Array.prototype.slice.call(document.querySelectorAll('[role="tabpanel"]'));

  if (tabs.length && panels.length) {
    var activate = function (name, focus) {
      tabs.forEach(function (t) {
        var on = t.getAttribute('data-tab') === name;
        t.setAttribute('aria-selected', on ? 'true' : 'false');
        t.setAttribute('tabindex', on ? '0' : '-1');
        if (on && focus) t.focus();
      });
      panels.forEach(function (p) {
        p.hidden = p.id !== 'tab-' + name;
      });
    };

    tabs.forEach(function (t, i) {
      t.addEventListener('click', function () {
        var name = t.getAttribute('data-tab');
        activate(name, false);
        history.replaceState(null, '', '#' + name);
      });
      t.addEventListener('keydown', function (e) {
        var idx = i;
        if (e.key === 'ArrowRight') idx = (i + 1) % tabs.length;
        else if (e.key === 'ArrowLeft') idx = (i - 1 + tabs.length) % tabs.length;
        else if (e.key === 'Home') idx = 0;
        else if (e.key === 'End') idx = tabs.length - 1;
        else return;
        e.preventDefault();
        var name = tabs[idx].getAttribute('data-tab');
        activate(name, true);
        history.replaceState(null, '', '#' + name);
      });
    });

    /* Deep links: platforms.html#linux or legacy #tab-linux */
    var hash = window.location.hash.replace(/^#(tab-)?/, '');
    var initial = tabs.some(function (t) { return t.getAttribute('data-tab') === hash; }) ? hash : 'windows';
    activate(initial, false);
  }

  /* ── 5. GitHub repos (projects page) ──────────────────── */
  var repoContainer = document.getElementById('github-repos');
  var statRepos     = document.getElementById('stat-repos');

  if (repoContainer && CFG.githubUser) {
    var repoFail = function () {
      repoContainer.innerHTML = '<p class="muted">Could not load repositories right now. ' +
        '<a href="' + escapeHtml(CFG.githubProfileUrl || '#') + '">See them on GitHub</a>.</p>';
    };

    fetch('https://api.github.com/users/' + encodeURIComponent(CFG.githubUser) + '/repos?sort=pushed&per_page=50')
      .then(function (res) { if (!res.ok) throw new Error(res.status); return res.json(); })
      .then(function (repos) {
        if (!Array.isArray(repos)) return repoFail();

        /* Most starred/forked first, then most recently pushed */
        /* Skip forks and repositories with no code yet (GitHub gives those no language) */
        repos = repos.filter(function (r) { return !r.fork && r.language; });
        if (statRepos) statRepos.textContent = repos.length;
        repos.sort(function (a, b) {
          var scoreA = (a.stargazers_count || 0) + (a.forks_count || 0) * 2;
          var scoreB = (b.stargazers_count || 0) + (b.forks_count || 0) * 2;
          if (scoreB !== scoreA) return scoreB - scoreA;
          return new Date(b.pushed_at) - new Date(a.pushed_at);
        });

        var html = '';
        repos.forEach(function (repo) {
          var stars = repo.stargazers_count || 0;
          var forks = repo.forks_count || 0;
          var hot   = (stars + forks * 2) >= 3;

          html += '<a class="repo-card" href="' + escapeHtml(repo.html_url) + '" target="_blank" rel="noopener">';
          html += '<h3>' + escapeHtml(repo.name) + '</h3>';
          html += '<p>' + escapeHtml(repo.description || 'No description') + '</p>';
          html += '<div class="repo-meta">';
          if (repo.language) html += '<span class="repo-lang">' + escapeHtml(repo.language) + '</span>';
          if (hot) html += '<span class="repo-hot">Popular</span>';
          if (stars) html += '<span>' + stars + ' stars</span>';
          if (forks) html += '<span>' + forks + ' forks</span>';
          html += '<span>Updated ' + timeAgo(new Date(repo.pushed_at)) + '</span>';
          html += '</div></a>';
        });

        repoContainer.innerHTML = html || '<p class="muted">No public repositories yet.</p>';
      })
      .catch(repoFail);
  }

  /* ── 6. Twitch players + chat (gaming page) ───────────── */
  var parents = (CFG.embedParents || []).slice();
  if (window.location.hostname && parents.indexOf(window.location.hostname) === -1) {
    parents.push(window.location.hostname);
  }
  var parentQuery = parents.map(function (p) {
    return "parent=" + encodeURIComponent(p);
  }).join("&");

  function embedFor(channel, containerId, withChat, title) {
    var el = document.getElementById(containerId);
    if (!el || !channel) return;
    var ch = encodeURIComponent(channel);
    el.appendChild(makeIframe(
      "https://player.twitch.tv/?channel=" + ch + "&" + parentQuery,
      title
    ));
    if (withChat) {
      var chat = document.getElementById(containerId.replace("-player", "-chat"));
      if (chat) {
        chat.appendChild(makeIframe(
          "https://www.twitch.tv/embed/" + ch + "/chat?" + parentQuery,
          title.replace("stream", "chat")
        ));
      }
    }
  }

  if (CFG.gaming) {
    embedFor(CFG.gaming.twitchChannel, "twitch-player", true, CFG.gaming.name + " live stream on Twitch");
  }

  function makeIframe(src, title) {
    var f = document.createElement('iframe');
    f.src = src;
    f.title = title;
    f.setAttribute('allowfullscreen', '');
    f.setAttribute('loading', 'lazy');
    f.setAttribute('referrerpolicy', 'strict-origin-when-cross-origin');
    return f;
  }

  /* ── Helpers ──────────────────────────────────────────── */
  function timeAgo(date) {
    var s = Math.floor((Date.now() - date) / 1000);
    if (s < 60) return 'just now';
    var m = Math.floor(s / 60); if (m < 60) return m + 'm ago';
    var h = Math.floor(m / 60); if (h < 24) return h + 'h ago';
    var d = Math.floor(h / 24); if (d < 30) return d + 'd ago';
    var mo = Math.floor(d / 30); if (mo < 12) return mo + 'mo ago';
    return Math.floor(mo / 12) + 'y ago';
  }

  function escapeHtml(str) {
    var div = document.createElement('div');
    div.appendChild(document.createTextNode(String(str)));
    return div.innerHTML;
  }
})();
