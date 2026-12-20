(() => {
  const year = document.querySelector('.signature time');
  if (year) year.textContent = new Date().getFullYear();

  const instruments = new Map();
  const reducedMotion = matchMedia('(prefers-reduced-motion: reduce)');
  const keyboardStrip = matchMedia('(width > 40em) and (not (any-pointer: coarse))');
  const hasKeycaps = () => keyboardStrip.matches && !document.documentElement.hasAttribute('data-touch');
  const sharedKit = !!document.getElementById('robodrummer') && Howler.usingWebAudio;
  const viewer = document.querySelector('dialog.viewer');
  const kit = document.querySelector('.drum-machine__section');
  // A sideways refusal is separate from the glyph's vertical strike.
  const shakeFrames = [
    { translate: '0px', offset: 0, easing: 'ease-out' },
    { translate: '-3px', offset: .14, easing: 'ease-in-out' },
    { translate: '2.75px', offset: .39, easing: 'ease-in-out' },
    { translate: '-1.75px', offset: .63, easing: 'ease-in-out' },
    { translate: '.85px', offset: .84, easing: 'ease-in-out' },
    { translate: '0px', offset: 1 }
  ];

  // Follow only the most recent blocked press. A real hit takes priority.
  let pending, pops = [];
  function clearHint() {
    if (pending) pending.onfinish = null;
    pending = null;
    for (const pop of pops) pop.cancel();
    pops.length = 0;
  }
  function hintAfter(shake, desktop) {
    clearHint();
    pending = shake;
    shake.onfinish = () => {
      pending = null;
      if (reducedMotion.matches || !kit.classList.contains('paired')) return;
      const peak = { scale: desktop ? '1.15' : '1.065', offset: .30, easing: 'ease-in-out' };
      const frames = [
        { scale: '1', easing: 'cubic-bezier(.2,.65,.35,1)' },
        peak,
        { scale: '.985', offset: .73, easing: 'ease-out' },
        { scale: '1' }
      ];
      kit.querySelectorAll('.drum-machine__item:enabled').forEach((pad, i) => {
        if (pad.matches(':active, .drum-machine__item--touched, :has(.key-pressed-hold)')) return;
        const target = desktop ? pad.querySelector('.drum-machine__item-key') : pad;
        pops.push(target.animate(frames, { duration: 230, delay: 52 * i, id: 'playable-pop' }));
      });
    };
  }
  if (kit && document.getElementById('robodrummer')) {
    new MutationObserver(clearHint).observe(kit, { attributes: true, attributeFilter: ['class'] });
    reducedMotion.addEventListener('change', clearHint);
    document.addEventListener('visibilitychange', clearHint);
  }

  function flash(element, className) {
    if (reducedMotion.matches) return;
    // Only a retrigger needs an animation lookup. Reading immediately
    // after adding the class forces a synchronous style update.
    if (!element.classList.contains(className)) {
      element.classList.add(className);
      return;
    }
    for (const animation of element.getAnimations?.() ?? []) {
      if (animation.animationName) animation.currentTime = 0;
    }
  }

  for (const pad of document.querySelectorAll('.drum-machine__item')) {
    const key = pad.querySelector('.drum-machine__item-key');
    const glyph = pad.querySelector('svg');
    const name = key.id.slice(4);
    // The robot kit shares one set of decoded sounds with the manual pads.
    // Keep Howler ready as a fallback if the kit or a sample fails.
    const sound = new Howl({ src: ['/sounds/' + name + '.wav'], preload: !sharedKit });

    if (!pad.classList.contains('hidden')) {
      pad.addEventListener('animationend', event => {
        if (event.target === pad) show();
      });
      pad.addEventListener('focus', show);
    }

    function show() {
      pad.classList.remove('hidden', 'drum-intro', 'drum-intro-2');
    }

    let shake;
    function hit(held = false) {
      if (pad.disabled) {
        if (pad.classList.contains('hidden') || reducedMotion.matches) return;
        const desktop = hasKeycaps();
        shake?.cancel();
        shake = (desktop ? key : pad).animate(shakeFrames, 185);
        if (kit) hintAfter(shake, desktop);
        return;
      }
      if (pending || pops.length) clearHint();
      const strike = new CustomEvent('drumstrike', {bubbles:true, cancelable:true, detail:name});
      if (pad.dispatchEvent(strike)) {
        if (sharedKit && sound.state() === 'unloaded') sound.load();
        sound.play();
      }
      if (pad.classList.contains('hidden') || pad.classList.contains('drum-intro') ||
          pad.classList.contains('drum-intro-2')) show();
      if (held) key.classList.add('key-pressed-hold');
      // The touch layout already depresses the whole pad on a manual hit.
      if (hasKeycaps()) {
        if (!held) flash(key, 'sound-played');
        flash(glyph, 'sound-played-glyph');
      }
    }

    const fingers = new Set();
    instruments.set(key.textContent.toLowerCase(), { key, pad, hit, fingers });

    // Scope Safari's native double-tap suppression to the pad that was hit.
    // Audio is triggered only on pointerdown, including secondary fingers.
    function preventGesture(event) {
      if (event.cancelable) event.preventDefault();
    }
    pad.addEventListener('touchstart', preventGesture, { passive: false });
    pad.addEventListener('touchend', preventGesture, { passive: false });

    pad.addEventListener('pointerdown', event => {
      if (event.button !== 0) return;
      if (event.pointerType === 'touch' && !pad.disabled) {
        fingers.add(event.pointerId);
        pad.classList.add('drum-machine__item--touched');
      }
      hit();
    });
    // Touch pointers get implicit capture. Release only the finger that lifted.
    function release(event) {
      if (fingers.delete(event.pointerId) && !fingers.size) {
        pad.classList.remove('drum-machine__item--touched');
      }
    }
    pad.addEventListener('pointerup', release);
    pad.addEventListener('pointercancel', release);
    pad.addEventListener('lostpointercapture', release);

    // Keyboard and assistive clicks have no preceding pointer contact.
    pad.addEventListener('click', event => {
      if (event.detail === 0) hit();
    });
    key.addEventListener('animationend', () => key.classList.remove('sound-played'));
    glyph.addEventListener('animationend', () => glyph.classList.remove('sound-played-glyph'));
  }

  document.addEventListener('keydown', event => {
    if (event.defaultPrevented || event.repeat || event.isComposing || viewer?.open ||
        event.metaKey || event.ctrlKey || event.altKey ||
        event.target.isContentEditable || event.target.matches?.('input, textarea, select')) return;
    instruments.get(event.key.toLowerCase())?.hit(true);
  });

  document.addEventListener('keyup', event => {
    instruments.get(event.key.toLowerCase())?.key.classList.remove('key-pressed-hold');
  });

  window.addEventListener('blur', () => {
    for (const { key, pad, fingers } of instruments.values()) {
      fingers.clear();
      key.classList.remove('key-pressed-hold');
      pad.classList.remove('drum-machine__item--touched');
    }
  });
})();
