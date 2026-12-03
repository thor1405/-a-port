// UI interactions: loader, nav, typing, reveal, counters, tilt + spotlight, magnetic buttons,
// scroll progress, active nav, timeline fill, cursor glow, flip cards
(function () {
  const reduced = matchMedia('(prefers-reduced-motion: reduce)').matches;
  const canHover = matchMedia('(hover: hover)').matches;
  document.getElementById('year').textContent = new Date().getFullYear();

  // Loader
  const hideLoader = () => document.getElementById('loader').classList.add('done');
  window.addEventListener('load', () => setTimeout(hideLoader, 400));
  setTimeout(hideLoader, 3500); // safety net if the CDN is slow

  // Nav + mobile menu
  const nav = document.getElementById('nav');
  const burger = document.getElementById('burger');
  const menu = nav.querySelector('nav');
  burger.addEventListener('click', () => { burger.classList.toggle('open'); menu.classList.toggle('open'); });
  menu.querySelectorAll('a').forEach(a => a.addEventListener('click', () => { burger.classList.remove('open'); menu.classList.remove('open'); }));

  // Scroll progress bar + timeline fill
  const bar = document.createElement('div'); bar.className = 'progress'; document.body.appendChild(bar);
  const timeline = document.querySelector('.timeline');
  const tItems = [...document.querySelectorAll('.t-item')];
  function onScroll() {
    nav.classList.toggle('scrolled', scrollY > 40);
    const max = document.documentElement.scrollHeight - innerHeight;
    bar.style.transform = `scaleX(${max > 0 ? scrollY / max : 0})`;
    if (timeline) {
      const r = timeline.getBoundingClientRect();
      const line = innerHeight * 0.6 - r.top;
      timeline.style.setProperty('--prog', Math.min(1, Math.max(0, line / r.height)));
      tItems.forEach(it => it.classList.toggle('active', it.getBoundingClientRect().top + 30 < innerHeight * 0.6));
    }
  }
  addEventListener('scroll', onScroll, { passive: true });
  onScroll();

  // Highlight the nav link of the section in view
  const links = [...menu.querySelectorAll('a[href^="#"]')];
  const secObs = new IntersectionObserver(entries => {
    entries.forEach(en => {
      if (en.isIntersecting) links.forEach(l => l.classList.toggle('active', l.getAttribute('href') === '#' + en.target.id));
    });
  }, { rootMargin: '-45% 0px -50% 0px' });
  document.querySelectorAll('section[id]').forEach(s => secObs.observe(s));

  // Typing roles
  const roles = ['MBA — Marketing & Business Analytics', 'Event Coordinator & Team Leader', 'BCom (ACCA) Graduate', 'Award-winning Visual Storyteller'];
  const typed = document.getElementById('typed');
  let r = 0, c = 0, del = false;
  (function type() {
    const word = roles[r];
    typed.textContent = word.slice(0, c);
    if (!del && c < word.length) c++;
    else if (!del) { del = true; return setTimeout(type, 1800); }
    else if (c > 0) c--;
    else { del = false; r = (r + 1) % roles.length; }
    setTimeout(type, del ? 35 : 70);
  })();

  // Counters
  function count(el) {
    const target = parseFloat(el.dataset.count), dec = +(el.dataset.dec || 0), suf = el.dataset.suffix || '';
    const start = performance.now(), dur = 1600;
    (function step(now) {
      const p = Math.min((now - start) / dur, 1), e = 1 - Math.pow(1 - p, 3);
      el.textContent = (target * e).toFixed(dec) + (p === 1 ? suf : '');
      if (p < 1) requestAnimationFrame(step);
    })(start);
  }
  // Re-run a counter when its card is clicked
  document.querySelectorAll('.stat').forEach(st => st.addEventListener('click', () => count(st.querySelector('[data-count]'))));

  // Reveal on scroll (staggered)
  const io = new IntersectionObserver(entries => {
    entries.forEach(en => {
      if (!en.isIntersecting) return;
      const el = en.target;
      const siblings = [...el.parentElement.children].filter(s => s.classList.contains('reveal'));
      el.style.transitionDelay = (siblings.indexOf(el) % 6) * 90 + 'ms';
      el.classList.add('in');
      el.querySelectorAll('[data-count]').forEach(count);
      setTimeout(() => (el.style.transitionDelay = ''), 1200);
      io.unobserve(el);
    });
  }, { threshold: 0.15 });
  document.querySelectorAll('.reveal').forEach(el => io.observe(el));

  // Cards: cursor spotlight everywhere, 3D tilt on hover devices (not on the MBA card, so its chart can be dragged)
  document.querySelectorAll('.tilt').forEach(card => {
    card.classList.add('spot');
    const doTilt = canHover && !reduced && !card.classList.contains('mba-card');
    card.addEventListener('mousemove', e => {
      const b = card.getBoundingClientRect();
      const x = (e.clientX - b.left) / b.width, y = (e.clientY - b.top) / b.height;
      card.style.setProperty('--mx', x * 100 + '%');
      card.style.setProperty('--my', y * 100 + '%');
      if (doTilt) card.style.transform = `perspective(900px) rotateX(${-(y - 0.5) * 10}deg) rotateY(${(x - 0.5) * 10}deg) translateZ(6px)`;
    });
    card.addEventListener('mouseleave', () => (card.style.transform = ''));
  });

  if (canHover && !reduced) {
    // Magnetic buttons
    document.querySelectorAll('.btn, .nav-cta').forEach(btn => {
      btn.addEventListener('mousemove', e => {
        const b = btn.getBoundingClientRect();
        btn.style.transform = `translate(${(e.clientX - b.left - b.width / 2) * 0.25}px, ${(e.clientY - b.top - b.height / 2) * 0.35}px)`;
      });
      btn.addEventListener('mouseleave', () => (btn.style.transform = ''));
    });

    // Soft glow that follows the cursor
    const glow = document.createElement('div'); glow.className = 'cursor-glow'; document.body.appendChild(glow);
    let gx = innerWidth / 2, gy = innerHeight / 2, tx = gx, ty = gy, running = false;
    function follow() {   // only animates while the cursor is moving, then stops
      gx += (tx - gx) * 0.12; gy += (ty - gy) * 0.12;
      glow.style.transform = `translate(${gx}px, ${gy}px)`;
      if (Math.abs(tx - gx) + Math.abs(ty - gy) > 0.5) requestAnimationFrame(follow); else running = false;
    }
    addEventListener('pointermove', e => {
      tx = e.clientX; ty = e.clientY;
      if (!running) { running = true; requestAnimationFrame(follow); }
    }, { passive: true });
  }

  // Tap to flip award cards on touch devices
  document.querySelectorAll('.flip').forEach(f => f.addEventListener('click', () => f.classList.toggle('flipped')));
})();
