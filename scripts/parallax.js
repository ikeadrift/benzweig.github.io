(() => {
  const gallery = document.querySelector('.photos.spaced');
  if (!gallery) return;

  let exit, midpoint, fadeOnly, divisor, entryDistance;
  let fadeStrength = 0, fadeSpan = 1, fadeCurve = ease, positionCurve = ease;
  const reduced = matchMedia('(prefers-reduced-motion: reduce)');
  const photos = Array.from(gallery.querySelectorAll('button'), node => ({node, y: 0}));
  let frame = 0, remeasure = true;

  // Safari's toolbar resizes innerHeight while the page is moving. Measure
  // the full viewport instead so its motion never advances a photo's curve.
  const viewport = document.createElement('div');
  viewport.setAttribute('aria-hidden','true');
  viewport.setAttribute('data-viewport','');
  viewport.style.cssText = 'position:fixed;top:0;left:0;width:0;height:100vh;height:100lvh;visibility:hidden;pointer-events:none';
  document.body.append(viewport);

  function ease(t) {
    return t <= 0 ? 0 : t >= 1 ? 1 : t * t * (3 - 2 * t);
  }

  function curve(name) {
    switch (name) {
      case 'linear': return t => t;
      case 'in': return t => t*t;
      case 'out': return t => 1-(1-t)**2;
      case 'in-out': return t => t<.5 ? 4*t**3 : 1-4*(1-t)**3;
      default: return ease;
    }
  }

  function percent(value, fallback) {
    const n = Number(value);
    return Math.max(0, Math.min(100, Number.isFinite(n) ? n : Number(fallback))) / 100;
  }

  function readFade() {
    const data = gallery.dataset;
    fadeSpan = percent(data.span, data.defaultSpan);
    fadeStrength = percent(data.fade, data.defaultFade);
    fadeCurve = curve(gallery.dataset.easing);
    positionCurve = curve(gallery.dataset.position);
  }

  // Bound the offset on tall screens.
  function offset(distance, travel) {
    if (distance >= travel || travel <= 0) return 0;
    return Math.min(exit ? 34 : 39, travel / divisor) * (1-positionCurve(Math.max(0,distance/travel)));
  }

  // Fade the tile itself. The inner image still owns its independent
  // load/decode fade, and the zoomed photo always uses its full opacity.
  function opacity(photo, value) {
    if (photo.opacity === value) return;
    photo.handoff?.cancel();
    photo.handoff = null;
    photo.opacity = value;
    photo.node.style.opacity = value < 1 ? String(value) : '';
  }

  // Reflect asymmetric curves at the center so even Ease in and Ease out
  // pass through the photo's resting position exactly at the midpoint.
  function across(photo, scroll) {
    const t = Math.max(0,Math.min(1,(scroll-photo.entry)/(photo.exit-photo.entry)));
    const asymmetric = gallery.dataset.position==='in' || gallery.dataset.position==='out';
    const p = asymmetric ? (t<.5 ? positionCurve(2*t)/2 : 1-positionCurve(2-2*t)/2) : positionCurve(t);
    let y = photo.amplitude * (1 - 2*p);
    if (photo.entry < 0) y *= ease(scroll / photo.fade);
    if (photo.exit > photo.limit) y *= ease((photo.limit - scroll) / photo.fade);
    return y;
  }

  function draw() {
    frame = 0;
    const scroll = window.scrollY;
    if (remeasure) {
      // One batch of reads on layout changes. Subtract our own translation.
      const h = viewport.clientHeight || window.innerHeight;
      const limit = document.documentElement.scrollHeight - h;
      for (const photo of photos) {
        const rect = photo.node.getBoundingClientRect();
        const top = rect.top + scroll - photo.y;
        const bottom = top + rect.height;
        photo.entry = top - h;
        photo.exit = bottom;
        // Preserve the original peek and reach the exact final position
        // even if a short last row has less than half a screen to travel.
        const room = Math.max(0, limit + h - bottom - 1);
        if (midpoint) {
          photo.limit = limit;
          photo.fadeRange = top < h ? 0 : Math.min((bottom - photo.entry)/2, limit - photo.entry);
          photo.fade = .32 * (photo.exit - photo.entry);
          // Bound the extra speed through the center to 3/11 of scrolling.
          photo.amplitude = Math.min(116, h / 9, (photo.exit - photo.entry) / 11, room);
          continue;
        }
        const travel = Math.min(entryDistance * h, limit - photo.entry);
        photo.inRange = top < h ? 0 : Math.min(travel, divisor * room);
        photo.fadeRange = photo.inRange;
        photo.outRange = !exit || bottom > limit ? 0 : Math.min(.48*h, bottom, bottom-photo.entry-photo.inRange);
      }
      remeasure = false;
    }

    // The lower edge starts each photo below its grid slot. The optional
    // upper edge mirrors the effect. Reversing scroll retraces the same path.
    for (const photo of photos) {
      const y = fadeOnly ? 0 : midpoint ? across(photo, scroll) :
        offset(scroll - photo.entry, photo.inRange) - offset(photo.exit - scroll, photo.outRange);
      if (fadeStrength) {
        const visible = scroll - photo.entry - y;
        // Span shortens only the opacity ramp, leaving the position untouched.
        const distance = fadeSpan * photo.fadeRange;
        const progress = distance > 0 ? Math.max(0, Math.min(1, visible/distance)) : 1;
        photo.alpha = 1 - fadeStrength * (1 - fadeCurve(progress));
        opacity(photo, photo.selected ? 1 : photo.alpha);
      }
      if (photo.y === y) continue;
      photo.y = y;
      photo.node.style.transform = y ? `translateY(${y}px)` : '';
    }
  }

  function schedule() {
    if (!frame && !reduced.matches) frame = requestAnimationFrame(draw);
  }

  function resize() {
    remeasure = true;
    schedule();
  }

  // The viewer measures its dismissal target immediately after paging.
  function reposition() {
    cancelAnimationFrame(frame);
    remeasure = true;
    draw();
  }

  const sizes = window.ResizeObserver && new ResizeObserver(resize);
  // Keep a partially faded thumbnail solid during the zoom handoff. Rejoin
  // the scroll curve gently on dismissal. A new scroll takes control at once.
  const selection = new MutationObserver(changes => {
    for (const {target} of changes) {
      const photo = photos.find(item => item.node === target);
      if (!photo) continue;
      const selected = target.classList.contains('selected');
      if (photo.selected === selected) continue;
      photo.selected = selected;
      const alpha = photo.alpha ?? 1;
      opacity(photo, selected ? 1 : alpha);
      if (!selected && alpha < 1 && target.animate) {
        photo.handoff = target.animate([{opacity:1},{opacity:alpha}], {duration:130,easing:'ease-out'});
      }
    }
  });
  function configure() {
    selection.disconnect();
    if (reduced.matches) {
      gallery.removeEventListener('galleryreposition', reposition);
      removeEventListener('scroll', schedule);
      removeEventListener('resize', resize);
      removeEventListener('pageshow', resize);
      sizes?.disconnect();
      cancelAnimationFrame(frame);
      frame = 0;
      for (const photo of photos) {
        if (photo.y) photo.node.style.transform = '';
        photo.y = 0;
        if (fadeStrength) opacity(photo, 1);
      }
    } else {
      if (fadeStrength) {
        for (const photo of photos) photo.selected = photo.node.classList.contains('selected');
        selection.observe(gallery, {attributes:true,subtree:true,attributeFilter:['class']});
      }
      gallery.addEventListener('galleryreposition', reposition);
      addEventListener('scroll', schedule, {passive: true});
      if (!sizes) addEventListener('resize', resize);
      addEventListener('pageshow', resize);
      sizes?.observe(gallery);
      sizes?.observe(document.body);
      sizes?.observe(viewport);
      resize();
    }
  }

  function mode() {
    // Keep the current transforms until geometry has been sampled.
    if (fadeStrength) for (const photo of photos) opacity(photo, 1);
    midpoint = gallery.hasAttribute('data-midpoint');
    exit = !midpoint && gallery.hasAttribute('data-exit');
    fadeOnly = gallery.hasAttribute('data-fade-only');
    // The comparison reads these same defaults without turning them into
    // explicit slider overrides when switching between modes.
    const entry = !midpoint && !exit && !fadeOnly;
    const data = gallery.dataset;
    data.defaultDistance = entry ? 25 : exit ? 48 : 50;
    data.defaultFade = entry ? 60 : fadeOnly ? 14 : 0;
    data.defaultSpan = entry ? 75 : 100;
    entryDistance = percent(data.distance, data.defaultDistance);
    readFade();
    divisor = exit ? 11.5 : 10;
    configure();
    if (!reduced.matches) reposition();
  }

  mode();
  gallery.addEventListener('gallerymodechange', mode);
  gallery.addEventListener('galleryfadechange', () => {
    const wasActive = Boolean(fadeStrength);
    readFade();
    if (wasActive !== Boolean(fadeStrength)) {
      if (!fadeStrength) for (const photo of photos) opacity(photo, 1);
      configure();
    }
    schedule();
  });
  reduced.addEventListener('change', configure);
})();
