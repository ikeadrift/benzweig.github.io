(() => {
  const photos = document.querySelector('.photos');
  const frames = [...photos.querySelectorAll('button')];
  const viewer = document.querySelector('.viewer');
  let image = viewer.querySelector('img');
  let current = 0;

  const reduced = matchMedia('(prefers-reduced-motion: reduce)');
  const guided = photos.hasAttribute('data-guided');
  const hiddenScale = .91;
  const pageBackdrop = CSS.supports('-webkit-touch-callout', 'none');
  viewer.toggleAttribute('data-page-backdrop', pageBackdrop);

  // Safari clips fixed layers at the toolbar. Anchor to the locked page
  // once, then update only on a layout change or a deliberate grid move.
  function alignViewer() {
    viewer.style.inlineSize = document.body.getBoundingClientRect().width + 'px';
    viewer.style.top = scrollY + 'px';
  }
  const pageResize = pageBackdrop && window.ResizeObserver && new ResizeObserver(alignViewer);

  function watch(frame, img) {
    function clearPreview() {
      frame.style.removeProperty('--preview');
    }

    function fallback() {
      // Retry the small JPEG if a responsive rendition failed.
      if (img.hasAttribute('srcset')) {
        img.removeAttribute('srcset');
      } else {
        img.style.opacity = '1';
        clearPreview();
      }
    }

    img.addEventListener('error', fallback);
    if (img.complete && img.naturalWidth && !document.documentElement.hasAttribute('data-drum-intro')) {
      // Back navigation and reduced motion can already have painted the photo.
      img.style.opacity = '1';
      clearPreview();
      return;
    }

    img.style.opacity = '0';
    async function finish() {
      // A source can change mid-decode on resize. Wait for that load if necessary.
      try { await img.decode?.(); } catch {}
      if (!img.complete || !img.naturalWidth) return;
      img.removeEventListener('load', finish);
      img.style.opacity = '1';
      if (!reduced.matches && img.animate) {
        const fade = img.animate([{opacity:0},{opacity:1}], {duration:165,easing:'ease-out'});
        fade.finished.then(clearPreview,clearPreview);
      } else clearPreview();
    }
    if (img.complete && img.naturalWidth) finish();
    else {
      img.addEventListener('load', finish);
      if (img.complete) fallback();
    }
  }

  function reveal(frame) {
    const template = frame.querySelector('template');
    if (!template) return;
    const img = template.content.querySelector('img');
    // This observer already limits the request window. Avoid a second native
    // lazy-load threshold delaying requests while the visitor is scrolling.
    img.loading = 'eager';
    template.replaceWith(template.content);
    watch(frame, img);
  }

  const deferred = [];
  for (const frame of frames) {
    const img = frame.querySelector('img');
    if (img) watch(frame,img);
    else deferred.push(frame);
  }

  if ('IntersectionObserver' in window && deferred.length) {
    let nearby;
    function observe(distance) {
      nearby?.disconnect();
      nearby = new IntersectionObserver(entries => {
        for (const {target,isIntersecting} of entries) {
          if (!isIntersecting) continue;
          reveal(target);
          nearby.unobserve(target);
        }
      }, {rootMargin: distance + 'px 0px'});
      for (const frame of deferred) if (frame.querySelector('template')) nearby.observe(frame);
    }
    const connection = navigator.connection;
    const conserve = connection?.saveData || connection?.effectiveType?.includes('2g');
    function browsing() {
      observe(Math.round(Math.min(1720,Math.max(1200,innerHeight*1.85))));
    }
    // Keep one observer on phones. Rebuilding it on the first swipe also
    // queued a burst of decodes during the toolbar animation.
    if (navigator.maxTouchPoints > 0 || matchMedia('(any-pointer: coarse)').matches) {
      observe(conserve ? 320 : 900);
    } else if (scrollY > 0 && !conserve) browsing();
    else {
      observe(320);
      if (!conserve) window.addEventListener('scroll',browsing,{once:true,passive:true});
    }
  } else deferred.forEach(reveal);

  // Returning from the viewer keeps the tab position without outlining
  // the thumbnail. Restore visible focus on the next keyboard navigation.
  function quietFocus() {
    photos.setAttribute('data-quiet-focus','');
  }
  photos.addEventListener('pointerdown',quietFocus);
  document.addEventListener('keydown',event=>{
    if (event.key === 'Tab' || (event.key !== 'Escape' && photos.contains(event.target))) {
      photos.removeAttribute('data-quiet-focus');
    }
  },true);

  const cache = new Map();
  const easing = 'cubic-bezier(.22,.78,.2,1)';
  let motion, peer, peerMotion, drag, wheel, retap;
  const landings = new Map();
  let opening = 0;
  let closing = false, moved = false, paginated = false;

  function thumbnail(index) {
    reveal(frames[index]);
    return frames[index].querySelector('img');
  }

  // Move the grid behind the white layer only after committing to a new
  // photo. This also leaves the right background in place for a drag down.
  function returnRect() {
    const source = thumbnail(current);
    // Keyboard navigation can land between a focus scroll and the next
    // animation frame. Apply that scroll before testing thumbnail visibility.
    if (paginated) photos.dispatchEvent(new Event('galleryreposition'));
    let rect = source.getBoundingClientRect();
    if (!paginated) return rect;
    const top = window.visualViewport?.offsetTop ?? 0;
    const height = window.visualViewport?.height ?? innerHeight;
    if (rect.top >= top && rect.bottom <= top + height) return rect;

    // Center clipped or oversized photos. Account for the grid's translated
    // tiles synchronously, even if Escape arrives before the next frame.
    if (!closing) backdrop(1, 'direct');
    for (let i = 0; i < 2; i++) {
      const delta = rect.top - top + (rect.height - height) / 2;
      if (Math.abs(delta) < 1) break;
      const before = scrollY;
      // WebKit can round a fractional scroll again after the next paint.
      window.scrollBy({top:pageBackdrop ? Math.round(delta) : delta,behavior:'instant'});
      if (scrollY === before) break;
      if (pageBackdrop) alignViewer();
      photos.dispatchEvent(new Event('galleryreposition'));
      rect = source.getBoundingClientRect();
      if (rect.top >= top && rect.bottom <= top + height) break;
    }
    return rect;
  }

  // Keep only the two neighbors ready. The grid's decoded image is enough to
  // begin a gesture. Fetch the full-size rendition for the selected photo.
  function prepare(index) {
    if (!frames[index]) return null;
    if (!cache.has(index)) {
      const source = thumbnail(index);
      const node = new Image();
      node.draggable = false;
      node.alt = source.alt;
      node.src = source.currentSrc || source.src;
      cache.set(index, node);
      node.decode?.().catch(() => {});
    }
    return cache.get(index);
  }

  function select(index, entering = false) {
    frames[current].classList.remove('selected');
    current = index;
    const frame = frames[index];
    landings.get(index)?.cancel();
    landings.delete(index);
    frame.classList.add('selected');
    paginated = !entering;
    if (paginated) returnRect();
    // Keep the source behind the expanded image until its first composited frame.
    if (entering && !reduced.matches) {
      frame.classList.add('arriving');
      requestAnimationFrame(() => requestAnimationFrame(() => frame.classList.remove('arriving')));
    }
    image.removeAttribute('aria-hidden');
    image.style.transform = image.style.opacity = '';
    cache.set(index, image);
    for (const i of cache.keys()) if (Math.abs(i-index) > 1) cache.delete(i);
    prepare(index - 1);
    prepare(index + 1);

    upgradePhoto(index);
  }

  function upgradePhoto(index) {
    const large = thumbnail(index).dataset.large;
    if (large && image.getAttribute('src') !== large) {
      const target = image;
      const upgrade = new Image();
      upgrade.src = large;
      upgrade.decode().then(async () => {
        // A cached high-resolution image should not replace the texture mid-zoom.
        while (motion?.playState === 'running' && target === image && !closing)
          await motion.finished.catch(() => {});
        if (!viewer.open || closing || target !== image || index !== current) return;
        // Setting src on the visible node can leave a blank frame in WebKit.
        // Move the already decoded image into place, retaining any drag pose.
        upgrade.alt = target.alt;
        upgrade.draggable = false;
        upgrade.style.cssText = target.style.cssText;
        target.replaceWith(upgrade);
        image = upgrade;
        cache.set(index,image);
      }).catch(() => {});
    }
  }

  // Sample the damped spring once at release. The browser then composites
  // the entire move without measuring the DOM on each animation frame.
  function zoom(from, to, full, alpha, velocity, done) {
    if (reduced.matches || !image.animate) return done?.();
    const vx = velocity?.x || 0, vy = velocity?.y || 0;
    const speed = Math.hypot(vx,vy);
    // Taps, Escape, ArrowDown and a drag released at rest share the floor.
    // Let faster throws coast farther and take more time to settle.
    const strength = speed / Math.hypot(1.35,speed);
    const duration = closing ? 400 + 260*strength : 400;
    const spring = photos.dataset.zoom !== 'ease';
    const count = spring ? Math.ceil(duration * .12) : 1;
    const x = r => r.left + r.width/2 - full.left - full.width/2;
    const y = r => r.top + r.height/2 - full.top - full.height/2;
    const endX = x(to), endY = y(to);
    const dx = x(from)-endX, dy = y(from)-endY;

    // Project the release along its own vector. When the throw points
    // directly at a nearby thumbnail, shorten the coast to avoid crossing
    // it before the photo has even finished shrinking.
    const limit = 1 / Math.hypot(1, speed/7.2);
    const coast = speed / Math.hypot(.75,speed);
    const toward = Math.max(0, -(vx*dx + vy*dy)*limit / (dx*dx + dy*dy || 1));
    const coastTime = 52 / Math.hypot(1, 64*toward);

    // Most of the rebound is in depth. Limit the center's overshoot to
    // a small fraction of the tile even after a long diagonal throw.
    const reach = Math.hypot(dx,dy) + .5*speed*limit*coastTime;
    const travel = Math.abs(from.width-to.width)/to.width;
    const bounce = .01 + .012*strength;
    const rebound = speed
      ? bounce / Math.hypot(1,bounce*reach/(.034*to.width))
      : Math.min(.0096, .012/Math.max(1,travel), .034*to.width/Math.max(1,reach));
    const decay = -Math.log(rebound);
    const peakAt = .65;
    const crossAt = peakAt * (1 - Math.atan(Math.PI/decay)/Math.PI);
    const smallAt = crossAt - (.09 + .065*strength);
    const quiet = Math.min(.012, .0096*travel);
    const depth = quiet + (Math.min(.065,.024+.025*travel)-quiet)*strength;
    // Zero velocity at both ends. Negative curvature moves the fastest
    // part of the return earlier, leaving a long, quiet finish.
    const remaining = (p,curve) => (1-p)**3*(1+3*p+curve*p*p);

    // Pin all three landmarks, even on a short return. No per-frame layout.
    const frames = [];
    const steps = Array.from({length:count+1},(_,i)=>i/count);
    if (closing && spring) {
      for (const u of speed ? [smallAt,crossAt,peakAt] : [crossAt,peakAt])
        steps[Math.round(count*u)] = u;
    }
    for (const u of steps) {
      const t = u*duration;
      let size, position, carry = 0, inset = 0;
      if (closing) {
        const approach = Math.min(1, u/crossAt);
        const pull = 1 - coast*(1-approach)**2.65;
        const phase = u*pull/peakAt;
        position = phase <= 1
          ? Math.exp(-decay*phase)*(Math.cos(Math.PI*phase) + decay/Math.PI*Math.sin(Math.PI*phase))
          : -rebound*remaining((u-peakAt)/(1-peakAt),3);
        // At rest, drive all four edges with one spring so the photo
        // reaches its frame and settles in a single motion.
        size = position;
        if (speed) {
          // A flick rolls through the turn, growing as the center reverses.
          size = remaining(Math.min(1,u/smallAt),-coast);
          inset = depth*(1-size)*remaining(Math.max(0,(u-smallAt)/(1-smallAt)),-3);
          const arc = 1 - .5*approach*approach*(3-2*approach);
          carry = -limit*coastTime*Math.expm1(-t/coastTime)*arc;
        }
      } else {
        const tail = Math.max(0, 4*u-3);
        size = position = (1+t*.028)*Math.exp(-t*.028)*(1-tail*tail*(3-2*tail));
      }
      const tx = endX + (dx + vx*carry)*position;
      const ty = endY + (dy + vy*carry)*position;
      const mix = (a,b) => b + (a-b)*size;
      const sx = (mix(from.width,to.width)-to.width*inset)/full.width;
      const sy = (mix(from.height,to.height)-to.height*inset)/full.height;
      frames.push({offset:u, transform:`translate3d(${tx}px,${ty}px,0) scale(${sx},${sy})`, opacity:mix(alpha,1)});
    }
    animate(frames, duration, done, spring ? 'linear' : easing);
  }

  function removePeer() {
    if (!peer) return;
    // Cancel before detaching so a cached image cannot retain the previous fade.
    peerMotion?.cancel();
    peerMotion = null;
    peer.remove();
    peer.style.transform = peer.style.opacity = '';
    peer = null;
  }

  function resetMotion(keepPeer = false) {
    motion?.cancel();
    motion = null;
    if (!keepPeer) removePeer();
    image.style.transform = image.style.opacity = '';
    return image.getBoundingClientRect();
  }

  function backdrop(level, mode) {
    viewer.classList.toggle('dragging', mode === 'direct');
    viewer.classList.toggle('opening', mode === 'open');
    viewer.style.setProperty('--reveal', level);
  }

  function visualPose(node) {
    const style = getComputedStyle(node);
    return { transform:style.transform, opacity:Number(style.opacity) };
  }

  function animate(keyframes, duration, done, curve = easing) {
    if (reduced.matches || !image.animate) {
      done?.();
      return;
    }
    const active = image.animate(keyframes, {duration, easing:curve, fill:'both'});
    motion = active;
    active.onfinish = () => {
      // Keep the last frame while a press that began during the return
      // is still down. Its release decides whether to close or reopen.
      if (motion !== active || (closing && retap)) return;
      active.cancel();
      motion = null;
      done?.();
    };
  }

  photos.addEventListener('click', event => {
    const frame = event.target.closest('button');
    if (frame && !viewer.open) openPhoto(frames.indexOf(frame));
  });

  async function openPhoto(index) {
    const ticket = ++opening;
    wheel = null;
    const source = thumbnail(index);
    image.alt = source.alt;
    image.src = source.currentSrc || source.src;
    await image.decode?.().catch(() => {});
    if (ticket !== opening || viewer.open) return;
    if (!image.naturalWidth && source.dataset.large) {
      image.src = source.dataset.large;
      await image.decode?.().catch(() => {});
    }
    const start = source.getBoundingClientRect();
    if (ticket !== opening || viewer.open || !image.naturalWidth ||
        start.bottom <= 0 || start.top >= innerHeight) return;
    backdrop(0, 'direct');
    if (pageBackdrop) {
      alignViewer();
      pageResize?.observe(document.body, {box:'border-box'});
    }
    viewer.showModal();
    viewer.focus({preventScroll:true});
    select(index,true);
    const full = image.getBoundingClientRect();
    moved = false;
    zoom(start, full, full, 1);
    backdrop(1, 'open');
  }

  function endDrag() {
    const gesture = drag;
    if (gesture?.frame) cancelAnimationFrame(gesture.frame);
    viewer.classList.remove('grabbing');
    drag = null;
    return gesture;
  }

  function dismiss(velocity) {
    if (closing || !viewer.open) return;
    closing = true;
    endDrag();
    const start = visualPose(image);
    const bounds = image.getBoundingClientRect();
    const other = peer && visualPose(peer);
    const full = resetMotion(true);
    if (peer && other && !reduced.matches) {
      peerMotion?.cancel();
      const edge = other.transform==='none' ? 0 : new DOMMatrix(other.transform).m41;
      peerMotion = peer.animate([other,pose(edge,0,0,hiddenScale)],{duration:85,easing:'ease-out',fill:'both'});
    }
    // Recheck after resizes or rotation while the viewer was open.
    const target = returnRect();
    const offscreen = target.bottom <= 0 || target.top >= innerHeight;
    backdrop(0);
    function finish() {
      removePeer();
      frames[current].classList.remove('selected','arriving');
      quietFocus();
      viewer.close();
      if (pageBackdrop) {
        pageResize?.disconnect();
        viewer.style.removeProperty('inline-size');
        viewer.style.removeProperty('top');
      }
      frames[current].focus({preventScroll:true});
      image.removeAttribute('src');
      cache.clear();
      closing = false;
    }
    if (offscreen) animate([start,{transform:'scale(.92)',opacity:0}],310,finish);
    else zoom(bounds, target, full, start.opacity, velocity, finish);
  }

  // The modal makes the grid inert. Hit-test only on a new press during
  // dismissal, giving the moving image priority over the tiles behind it.
  function catchPhoto(event) {
    const {clientX:x, clientY:y, pointerId:id} = event;
    const index = event.target === image ? current : frames.findIndex((frame,i) => {
      const r = (landings.has(i) ? thumbnail(i) : frame).getBoundingClientRect();
      return x >= r.left && x < r.right && y >= r.top && y < r.bottom;
    });
    if (index < 0) return;
    moved = true;
    retap = {id,x,y,index,ticket:++opening,target:index === current ? image : prepare(index)};
    viewer.setPointerCapture(id);
  }

  // When a different photo opens, finish the old return behind the scrim.
  // Express the same animation relative to the tile instead of the viewer.
  function landInGrid() {
    if (!motion || motion.playState === 'finished' || reduced.matches) return;
    const keys = motion.effect.getKeyframes();
    const end = new DOMMatrix(keys.at(-1).transform);
    const local = keys.map(({transform,computedOffset:offset}) => {
      const m = new DOMMatrix(transform);
      const x = m.m41-end.m41, y = m.m42-end.m42;
      return {offset,transform:`translate3d(${x}px,${y}px,0) scale(${m.m11/end.m11},${m.m22/end.m22})`};
    });
    const index = current;
    const landing = thumbnail(index).animate(local,motion.effect.getTiming());
    landing.currentTime = motion.currentTime ?? 0;
    landings.set(index,landing);
    landing.onfinish = () => {
      landing.cancel();
      if (landings.get(index) === landing) landings.delete(index);
    };
  }

  function reopen({index,target}) {
    const same = index === current;
    const start = (same ? image : thumbnail(index)).getBoundingClientRect();
    const alpha = same ? visualPose(image).opacity : 1;
    if (!same) landInGrid();
    resetMotion();
    closing = false;
    if (same) {
      upgradePhoto(index);
    } else {
      image.replaceWith(target);
      image = target;
      select(index,true);
    }
    const full = image.getBoundingClientRect();
    zoom(start,full,full,alpha);
    backdrop(1,'open');
  }

  async function releasePhoto(open) {
    const press = retap;
    retap = null;
    if (open && press.target.naturalWidth) return reopen(press);
    if (motion?.playState === 'finished') motion.onfinish();
    if (!open) return;
    // A distant tile may still be decoding. Let the old close finish
    // normally and honor the tap only if it's still the latest one.
    await press.target.decode?.().catch(() => {});
    if (press.ticket !== opening) return;
    if (!viewer.open) openPhoto(press.index);
    else if (closing && press.target.naturalWidth) reopen(press);
  }

  const pose = (x,opacity=1,y=0,scale=1) => ({
    transform:`translate3d(${x}px,${y}px,0) scale(${scale})`,opacity
  });
  const center = pose(0);

  function pair(step) {
    const next = prepare(current + step);
    if (peer === next) return;
    removePeer();
    if (!next) return;
    peer = next;
    peer.setAttribute('aria-hidden','true');
    viewer.append(peer);
  }

  function slide(indexStep, dx, distance, fade, commit, fromDrag = false, vx = 0) {
    if (indexStep) pair(indexStep);
    const outgoing = visualPose(image);
    backdrop(1);
    if (!peer) {
      image.style.transform = image.style.opacity = '';
      const recoil = commit ? [8, -6, 3, -1].map(x => pose(-indexStep*x)) : [];
      animate([outgoing,...recoil,center], commit ? 190 : 250, null, commit ? 'ease-in-out' : easing);
      return;
    }

    const edge = indexStep * distance;
    const progress = Math.min(1, Math.abs(dx)/distance);
    const incoming = fromDrag ? visualPose(peer) : pose(edge,fade ? 0 : 1);
    if (commit) {
      [image,peer] = [peer,image];
      peer.setAttribute('aria-hidden','true');
      viewer.prepend(image);
      select(current+indexStep);
    }
    image.style.transform = image.style.opacity = '';
    // Keep both photos on the same timeline. Only momentum toward the new
    // page speeds it up. Keys and a stationary release keep the normal timing.
    const speed = Math.max(0,-indexStep*vx);
    const duration = commit ? Math.max(135,(330-progress*155)/(1+.18*speed)) : 230;
    if (!reduced.matches && peer.animate) {
      const other = commit ? outgoing : incoming;
      peerMotion = peer.animate([other,pose(commit ? -edge : edge,fade ? 0 : other.opacity)],
        {duration,easing,fill:'both'});
    }
    animate([commit ? incoming : outgoing,center],duration,removePeer);
  }

  viewer.addEventListener('cancel', event => {
    event.preventDefault();
    dismiss();
  });
  viewer.addEventListener('click', () => {
    if (!moved) dismiss();
  });
  viewer.addEventListener('keydown', event => {
    if (event.metaKey || event.ctrlKey || event.altKey) return;
    // Handle Escape here too. A second quick native dialog cancellation
    // can close the modal before the return animation has finished.
    if (event.key === 'ArrowDown' || event.key === 'Escape') {
      event.preventDefault();
      dismiss();
      return;
    }
    if (closing || drag || !['ArrowLeft','ArrowRight'].includes(event.key)) return;
    event.preventDefault();
    navigate(event.key === 'ArrowRight' ? 1 : -1);
  });

  function navigate(step, vx = 0) {
    const full = resetMotion();
    slide(step, 0, (viewer.clientWidth+full.width)/2, true, true, false, vx);
  }

  // Keep a short history so a slow final pixel doesn't erase a flick.
  // The speed is in CSS pixels per millisecond, matching the zoom spring.
  function record(samples, t, x, y) {
    samples.push({t,x,y});
    while (samples.length>2 && samples[0].t < t-65) samples.shift();
  }

  function recordMouse({timeStamp:t,clientX:x,clientY:y}) {
    const samples = drag.samples;
    const last = samples[samples.length-1];
    if (t < last.t || (moved && last.x === x && last.y === y)) return;
    // A mouse can be held still for seconds, then travel a whole flick in
    // one delivered frame. Don't average that jump over the stationary hold.
    // Keep real timing for small corrections and for continuous movement.
    if (t-last.t > 65 && Math.hypot(x-last.x,y-last.y) >= 20) {
      samples.length = 0;
      record(samples,t-50,last.x,last.y);
    }
    record(samples,t,x,y);
  }

  function releaseVelocity(samples, time) {
    if (samples.length<2) return {x:0,y:0};
    const b = samples[samples.length-1];
    // Favor the last couple of frames when the hand speeds up or reverses.
    // Keep some of the longer estimate to smooth out a single noisy event.
    let i = samples.length-2;
    while (i>0 && b.t-samples[i].t<22) i--;
    const held = Math.max(0, time-b.t-24);
    const decay = Math.max(0, 1-held/65);
    const slope = (a,k) => (b[k]-a[k])/Math.max(12,b.t-a.t);
    const speed = k => decay*(.7*slope(samples[i],k)+.3*slope(samples[0],k));
    return {x:speed('x'),y:speed('y')};
  }

  // Give both desktop axes the same sensitivity, including trackpad input.
  const desktopMomentum = ({x,y}) => ({x:x*1.85, y:y*1.85});

  // Project a short distance beyond release. Pulling back cancels momentum
  // instead of counting as another flick away from the center.
  const projected = (distance, speed, ms) =>
    Math.max(0, Math.abs(distance) + Math.sign(distance)*speed*ms);

  // Group trackpad momentum into one gesture. Leave pinches and ambiguous
  // diagonals alone, and latch the axis once movement is decisive.
  viewer.addEventListener('wheel', event => {
    if (drag || event.ctrlKey || event.metaKey || window.visualViewport?.scale > 1) return;
    const {deltaX,deltaY,timeStamp:t} = event;
    const horizontal = Math.abs(deltaX)>Math.abs(deltaY)*1.25;
    const vertical = Math.abs(deltaY)>Math.abs(deltaX)*1.25;
    if (!horizontal && !vertical) return;
    if (event.cancelable) event.preventDefault();
    if (closing) return;
    const units = event.deltaMode===1 ? 16 : event.deltaMode===2 ? viewer.clientHeight : 1;
    if (!wheel || t-wheel.last>180) wheel = {x:0,y:0,samples:[{t:t-16,x:0,y:0}]};
    wheel.last = t;
    if (wheel.used) return;
    wheel.x -= deltaX*units;
    wheel.y -= deltaY*units;
    record(wheel.samples,t,wheel.x,wheel.y);
    // The first delta has no measured interval. Wait for a second sample
    // before treating a tiny scroll as a high-speed swipe.
    if (Math.max(Math.abs(wheel.x),Math.abs(wheel.y)) < 10) return;
    const velocity = desktopMomentum(releaseVelocity(wheel.samples,t));
    if (horizontal && Math.abs(wheel.x)>Math.abs(wheel.y)) {
      if (projected(wheel.x,velocity.x,36)<32) return;
      wheel.used = true;
      const step = -Math.sign(wheel.x);
      navigate(step,velocity.x);
    } else if (vertical && Math.abs(wheel.y)>Math.abs(wheel.x)) {
      if (projected(wheel.y,velocity.y,60)<56) return;
      wheel.used = true;
      dismiss(velocity);
    }
  }, {passive:false});

  viewer.addEventListener('pointerdown', event => {
    const mouse = event.pointerType==='mouse';
    if (retap || drag || !event.isPrimary || event.button !== 0 || (!mouse && window.visualViewport?.scale > 1)) return;
    if (closing) return catchPhoto(event);
    moved = false;
    const {clientX:x, clientY:y, timeStamp:t} = event;
    drag = {x,y,lastX:x,lastY:y,t,id:event.pointerId,mouse,samples:mouse ? [{t,x,y}] : []};
    viewer.setPointerCapture(event.pointerId);
  });

  // One reversible timeline for the neighbor. Horizontal travel still
  // controls paging, but vertical travel only changes the target state.
  function paintNeighbor(g) {
    if (g !== drag || !peer) return;
    const now = performance.now();
    const target = g.hideNeighbor ? 0 : 1;
    const delta = (now-g.lastPaint)/120;
    g.lastPaint = now;
    g.phase = reduced.matches ? target :
      Math.max(0,Math.min(1,g.phase + (target ? delta : -delta)));
    const amount = g.phase*g.phase*(3-2*g.phase);
    // Use one reversible phase for scale, retreat and opacity. Keep the
    // center of the neighbor on its horizontal track throughout.
    const {step,shift,progress} = g.neighbor;
    const retreat = (1-amount)*Math.min(36,shift*.32);
    const edge = step*(g.distance-shift+retreat);
    const scale = reduced.matches ? 1 : hiddenScale + (1-hiddenScale)*amount;
    Object.assign(peer.style,pose(edge,(g.mouse ? progress : 1)*amount,0,scale));
    if (g.phase!==target && !g.frame) {
      g.frame = requestAnimationFrame(() => {
        g.frame = 0;
        paintNeighbor(g);
      });
    }
  }

  // Keep shallow swipes nearly level. As the finger turns, ease out of
  // guidance in either direction. Cap the range so even a long swipe can
  // turn into a dismissal without having to retrace the horizontal movement.
  function guidedY(dx,dy) {
    if (!dx || !dy) return dy;
    const range = Math.min(.375*Math.abs(dx), 88);
    const guidance = 1 / (1 + (dy/range)**4)**.75;
    return dy * (1 - .98*guidance);
  }

  function trackPointer(event) {
    if (retap && event.pointerId === retap.id &&
        Math.hypot(event.clientX-retap.x,event.clientY-retap.y)>10) releasePhoto(false);
    if (!drag || event.pointerId !== drag.id) return;
    if (drag.mouse) {
      // Even the movements before the drag threshold help measure a short
      // mouse flick. Use the pointer itself, independent of image resistance.
      for (const e of event.getCoalescedEvents?.() || []) {
        if (e.timeStamp<event.timeStamp) recordMouse(e);
      }
      recordMouse(event);
    }
    const dx = event.clientX - drag.x;
    const rawY = event.clientY - drag.y;
    if (!moved) {
      if (Math.hypot(dx,rawY) < 6) return;
      moved = true;
      if (drag.mouse) viewer.classList.add('grabbing');
      drag.height = viewer.clientHeight;
      drag.cutoff = Math.max(36,Math.min(64,drag.height*.075));
      const start = image.getBoundingClientRect();
      const full = resetMotion();
      drag.from = {
        x:start.left+start.width/2-full.left-full.width/2,
        y:start.top+start.height/2-full.top-full.height/2,
        scale:start.width/full.width
      };
      drag.distance = (viewer.clientWidth + full.width)/2;
      if (!drag.mouse) record(drag.samples,drag.t,drag.from.x,drag.from.y);
    }

    drag.lastX = event.clientX;
    drag.lastY = event.clientY;

    const dy = guided ? guidedY(dx,rawY) : rawY;
    const travel = Math.hypot(dx,dy);
    const horizontal = travel ? dx*dx/(travel*travel) : 0;
    const vertical = 1-horizontal;
    const across = Math.abs(dx), down = Math.abs(rawY);
    const step = -Math.sign(dx);
    const previous = peer;
    if (step) pair(step);
    else removePeer();

    const shift = Math.min(Math.abs(dx),drag.distance);
    const progress = shift/drag.distance;
    // The photo can follow a slightly curved swipe without revealing the
    // grid. Ease into dismissal through the diagonal, in either direction.
    const turn = Math.max(0,Math.min(1,3*vertical-1));
    const exposure = Math.min(1,2*Math.abs(dy)/drag.height) * vertical * turn*turn*(3-2*turn);
    const carry = Math.max(0,1-travel/180);
    const scale = 1 - (reduced.matches ? 0 : .15*exposure) + (drag.from.scale-1)*carry;
    // Rubber-band at either end of the sequence. The resistance falls away
    // as the gesture turns into a dismissal.
    const edgeTravel = peer ? shift : 24*Math.tanh(shift/145);
    const x = -step*(horizontal*edgeTravel + vertical*shift*.86) + drag.from.x*carry;
    const y = dy*(1-.18*horizontal) + drag.from.y*carry;
    if (!drag.mouse) record(drag.samples,event.timeStamp,x,guided ? rawY : y);
    const fade = drag.mouse ? horizontal*progress : 0;
    Object.assign(image.style,pose(x,1-fade,y,scale));
    // A small buffer keeps tiny hand movements at the boundary from
    // repeatedly reversing the animation. Never flash a newly attached photo.
    // Wait for a sideways lead before revealing a neighbor. A vertical
    // start can turn into a page in the same drag. Once visible, give the
    // gesture more room to change direction before fading the neighbor.
    const verticalLead = guided && (drag.hideNeighbor === false
      ? down > 1.5*across
      : down > 0 && across < 1.15*down);
    // A long swipe can drift past the short landscape cutoff while still
    // pointing clearly sideways. Keep the neighbor and release in agreement.
    const hideAt = Math.max(drag.cutoff, across*.5);
    const hide = verticalLead || down >= hideAt - (drag.hideNeighbor ? 5 : 0);
    if (hide !== drag.hideNeighbor || previous !== peer) drag.lastPaint = performance.now();
    if (previous !== peer) drag.phase = hide || (guided && drag.hideNeighbor) ? 0 : 1;
    drag.hideNeighbor = hide;
    if (peer) {
      drag.neighbor = {step,shift,progress};
      paintNeighbor(drag);
    }
    // Let the opening fade finish even if paging starts immediately. Never
    // freeze a partially open scrim or touch its layers on a sideways swipe.
    if (exposure > 0) {
      drag.startReveal ??= Number(getComputedStyle(viewer,'::after').opacity);
      backdrop(Math.max(0,1-exposure-(1-drag.startReveal)*carry), 'direct');
    } else if (drag.startReveal != null) {
      drag.startReveal = null;
      backdrop(1, 'direct');
    }
  }
  viewer.addEventListener('pointermove', trackPointer);

  function release(event) {
    if (retap && event.pointerId === retap.id) {
      return releasePhoto(event.type === 'pointerup' &&
        Math.hypot(event.clientX-retap.x,event.clientY-retap.y)<=10);
    }
    if (!drag || event.pointerId !== drag.id) return;
    const up = event.type === 'pointerup';
    if (up && (event.clientX !== drag.lastX || event.clientY !== drag.lastY)) trackPointer(event);
    const gesture = endDrag();
    if (!moved || closing) {
      // An interrupted press can still be followed by a compatibility click.
      // Suppress it until the next pointerdown, just like a completed drag.
      if (!up) moved = true;
      return;
    }
    const dx = gesture.lastX - gesture.x;
    const dy = gesture.lastY - gesture.y;
    const measured = releaseVelocity(gesture.samples,event.timeStamp);
    const velocity = gesture.mouse ? desktopMomentum(measured) : measured;
    const flick = (d,v) => Math.abs(d)>20 && Math.sign(d)*v>.6;
    const travel = (d,v) => gesture.mouse ? projected(d,v,145) : Math.abs(d)+(flick(d,v)?60:0);
    const vertical = travel(dy,velocity.y);
    const sideways = travel(dx,velocity.x);
    // Hiding the neighbor is visual feedback. A long mouse sweep can cross
    // that boundary and still point decisively sideways at release.
    const sweep = gesture.mouse && Math.abs(dx)>1.6*Math.abs(dy) && sideways>1.6*vertical;
    const horizontal = sweep || (!gesture.hideNeighbor && sideways>vertical);
    // Some desktop viewers drop capture during a fast throw without ever
    // sending pointerup. Use the last real move, since capture loss can carry
    // unrelated coordinates. Only recover outward momentum on the chosen axis.
    // A real pointercancel, a hold or a reversal still cancels. endDrag above
    // also makes a later pointerup for this gesture a no-op.
    const outward = horizontal ? Math.sign(dx)*velocity.x : Math.sign(dy)*velocity.y;
    const released = up || (gesture.mouse && event.type==='lostpointercapture' && outward>.6);
    const closeThreshold = Math.min(innerHeight*.12,86);
    const close = released && !horizontal && (gesture.mouse
      ? Math.abs(dy)>=8 && vertical>closeThreshold
      : Math.abs(dy)>Math.min(innerHeight*.17,130) || flick(dy,velocity.y));
    const threshold = Math.min(gesture.distance*.22,125);
    const commit = released && horizontal && (gesture.mouse
      ? Math.abs(dx)>=8 && sideways>threshold
      : Math.abs(dx)>threshold || flick(dx,velocity.x));
    const step = -Math.sign(dx);
    if (close) dismiss(velocity);
    else slide(step,dx,gesture.distance,gesture.mouse,commit,true,velocity.x);
  }

  viewer.addEventListener('pointerup', release);
  viewer.addEventListener('pointercancel', release);
  viewer.addEventListener('lostpointercapture', release);
})();
