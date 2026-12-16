(() => {
  const year = document.querySelector('.signature time');
  if (year) year.textContent = new Date().getFullYear();

  const instruments = new Map();
  const reducedMotion = matchMedia('(prefers-reduced-motion: reduce)');

  function flash(element, className) {
    if (reducedMotion.matches) return;
    // Restart a short animation even on rapid repeated hits.
    element.classList.add(className);
    for (const animation of element.getAnimations?.() ?? []) {
      if (animation.animationName) animation.currentTime = 0;
    }
  }

  for (const pad of document.querySelectorAll('.drum-machine__item')) {
    const key = pad.querySelector('.drum-machine__item-key');
    const glyph = pad.querySelector('svg');
    const name = key.id.slice(4);
    const sound = new Howl({ src: ['/sounds/' + name + '.wav'] });

    if (!pad.classList.contains('hidden')) {
      pad.addEventListener('animationend', event => {
        if (event.target === pad) show();
      });
      pad.addEventListener('focus', show);
    }

    function show() {
      pad.classList.remove('hidden', 'drum-intro', 'drum-intro-2');
    }

    function hit(held = false) {
      show();
      sound.play();
      if (held) key.classList.add('key-pressed-hold');
      else flash(key, 'sound-played');
      flash(glyph, 'sound-played-glyph');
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
      if (event.pointerType === 'touch') {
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
    if (event.defaultPrevented || event.repeat || event.isComposing || document.querySelector('dialog[open]') ||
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
