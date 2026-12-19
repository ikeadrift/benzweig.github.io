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
      if (pad.disabled) return;
      show();
      // An active accompaniment can play this hit through its shared mixer.
      const strike = new CustomEvent('drumstrike', {bubbles:true, cancelable:true, detail:name});
      if (pad.dispatchEvent(strike)) sound.play();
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

(() => {
function createMix(context) {
  if (!context) return null;
  const mix = context.createGain();
  mix.gain.value = .25;
  const shaper = context.createWaveShaper();
  shaper.curve = Float32Array.from({length: 8193}, (_,i) => {
    const x = (i - 4096) / 1024;
    const excess = Math.abs(x) - .78;
    return excess <= 0 ? x : Math.sign(x) * (.78 + .20 * Math.tanh(excess / .20));
  });
  mix.connect(shaper).connect(context.destination);
  return mix;
}
// Pocket head + hand A, driven by the live clock and scheduled strokes.
function createFace(root, audio) {
  const get = id => root.querySelector('#a-'+id)
  const [head,ears,jaw,eyes,brow,perk,left,right] =
    ['head','ears','jaw','eyes','brow','perk','left','right'].map(get)
  const zs = [...get('zs').children]
  const features=get('features'), shell=get('case')
  const reduced = matchMedia('(prefers-reduced-motion: reduce)')
  const pose = {
    sleep:[3,-8,0,-4,-4,106,106,47,47],
    idle:[0,0,1,0,0,13,13,47,47],
    listen:[-1.1,-8.5,1.12,6.2,0.9,-10,17,45,48],
    play:[0,0,1,0,0,24,22,46,46]
  }
  const frames = pose.sleep.slice()
  const kinds = {r:[0,153],t:[1,265],y:[1,352],u:[0,178]}
  const clamp = n => Math.max(0,Math.min(1,n))
  const mix = (a,b,t) => a+(b-a)*t
  const wave = (t,width) => t<0 || t>=width ? 0 : Math.sin(Math.PI*t/width)
  const strike = (t,width) => t<0 || t>=width ? 0 : t<34 ? (t/34)**1.65 : (1-(t-34)/(width-34))**2
  const smooth = t => clamp(t)**2*(3-2*clamp(t))
  const pulse = (t,rise,hold,fall) =>
    smooth(t/rise)*(1-smooth((t-rise-hold)/fall))
  function nod(t,apex){
    const phase=t-Math.floor(t)
    return 0.5+0.5*Math.cos(Math.PI*(phase<apex ? phase/apex : (1-phase)/(1-apex)))
  }
  const hitTilt = {r:0.58,t:1.72,y:3.4,u:2.75}
  const hitJaw = {r:0.2,t:1.9,y:3.25,u:1.1}
  const attr = (el,key,value) => {
    const v=String(value)
    if(el.getAttribute(key)!==v) el.setAttribute(key,v)
  }
  const move = (el,v) => attr(el,'transform',v)
  const instrument = {closed:'r',open:'t',cymbal:'y',cowbell:'u'}
  let mode='sleep', start=performance.now(), last=start, wake=-2000
  let hits=[], beat=0, fast=0, half=0, nodWeight=0, hasClock=false, frame
  let state='sleep', clock=null, visible=true

  function request(){
    if (!frame && visible && !document.hidden) frame=requestAnimationFrame(draw)
  }
  function setAwake(awake){
    state=awake?'idle':'sleep'
    request()
  }
  function stop(){
    clock=null
    if(state!=='sleep') state='idle'
    hits=[]
    request()
  }
  function listen(player=null){
    clock=player
    state='listen'
    request()
  }
  function firstHit(){
    state='play'
    request()
  }
  function cue(name,time){
    const key=instrument[name]
    const [hand,duration]=kinds[key]
    // The tip reaches the drum 34 ms into the gesture.
    hits.push({key,time,hand,duration})
    request()
  }
  function draw(now){
    frame=0
    const still=reduced.matches
    const seconds=audio.currentTime
    const delta=Math.max(0,Math.min(100,now-last))
    last=now
    const locked=!!clock?.period && seconds<clock.expires
    const period=locked?clock.period:0
    const bpm=period?60/period:0
    if(locked){
      // Track the quarter-note phase independent of individual swung notes.
      // Unwrap to the nearest pulse and ease small phase corrections.
      const target=Math.floor(clock.step/4)+(seconds-clock.beatTime)/period
      if(!hasClock) beat=target
      else {
        const next=beat+delta/(1000*period)
        const drift=target-next
        beat=next+(drift-Math.round(drift))*(1-Math.exp(-delta/95))
      }
    }
    hasClock=locked
    for(const h of hits){
      h.at=now+(h.time-seconds)*1000-34
    }
    if(state!==mode){
      if(mode==='sleep') wake=now
      mode=state
      start=now
    }
    const age=Math.max(0,now-start)
    if(locked){
      const follow=1-Math.exp(-delta/110)
      fast=mix(fast,smooth((bpm-106)/86),follow)
      half=mix(half,0.84*smooth((bpm-136)/47),follow)
    }
    nodWeight=mix(nodWeight,locked?1:0,1-Math.exp(-delta/90))
    const asleep=mode==='sleep', attentive=mode==='listen'
    const alpha=still?1:1-Math.exp(-delta/(asleep?175:52))
    pose[mode].forEach((target,i)=>{
      const v=mix(frames[i],target,alpha)
      frames[i]=Math.abs(v-target)<0.001?target:v
    })
    let [y,tilt,opening,earL,earR,l,r,ly,ry]=frames
    let x=0, gap=0, rays=0, dip=0
    const angles=[l,r], heights=[ly,ry]
    if(!still) {
      const pop=asleep ? 0 : pulse(now-wake-27,163,15,233)
      if(asleep){
        const breath=Math.sin(age*2*Math.PI/4100)
        y+=0.91*breath
        tilt+=0.68*breath
        earL-=0.7*breath
        earR-=0.7*breath
      }else if(mode==='idle'){
        const breath=Math.sin(age*2*Math.PI/3710)
        y+=0.46*breath
        tilt+=0.32*breath
        opening*=1-pulse((age+2280)%3710,50,38,100)
      }else{
        // Keep the live quarter-note clock. Gradually lean into every other beat at fast tempos.
        const ms=period*1000 || 600
        const phase=beat-13/ms
        const roll=Math.PI*(phase-0.09)
        const bob=t=>mix(nod(t,0.64),nod(t/2,0.58),half)
        const weight=nodWeight*(attentive ? 0.43 : 1)*(1-0.18*fast)
        y+=weight*(5.8*bob(phase)-2.35)
        dip=0.62*weight*(1.45*bob(phase-18/ms)-0.55)
        tilt+=nodWeight*(attentive ? 1.18 : 1.65)*Math.cos(roll)
        x=nodWeight*(attentive ? 0.4 : 0.64)*Math.sin(roll+0.62)
        if(attentive){
          const flash=hasClock ? pulse(((beat%2+2)%2)*ms,58,37,Math.min(265,ms*0.52)) : wave(age,640)
          tilt-=1.85*flash
          opening+=0.07*flash
          earL+=3*flash
          rays=flash
        }
      }
      y-=4.3*pop
      opening+=0.24*pop
      earL+=3.9*pop
      earR+=3.9*pop
      rays=Math.max(rays,pop)
      for(const h of hits) {
        const t=now-h.at
        const power=strike(t,h.duration)
        const recoil=wave(t-h.duration*0.62,h.duration*0.6)
        // React relative to the audio cue, independently of the stick's lead time.
        const dt=1000*(seconds-h.time)
        const decay=h.key==='y'?215:h.key==='t'?146:112
        const reaction=pulse(dt,h.key==='y'?46:38,5,decay*(1-0.18*fast))
        const sign=h.hand===0?-1:1
        angles[h.hand]=mix(angles[h.hand],h.key==='u'?94:98,power)-recoil*(h.key==='y'?28:12)
        heights[h.hand]+=power*9-recoil*2
        tilt+=sign*reaction*hitTilt[h.key]
        gap=Math.max(gap,hitJaw[h.key]*reaction)
        if(h.key==='y'){
          opening*=1-pulse(dt+43,47,41,107)
          y-=2.1*reaction
          earL+=2.3*reaction
          earR+=2.3*reaction
        }
        if(h.key==='u') earL+=4.3*reaction
        if(h.key==='t') earR+=3.1*reaction
      }
    }
    hits=hits.filter(h=>now-h.at<h.duration*1.3+50)
    move(head,'translate('+x.toFixed(2)+' '+y.toFixed(2)+') rotate('+tilt.toFixed(2)+' 44 41)')
    move(features,'translate(0 '+dip.toFixed(2)+')')
    const corner=(43.5+gap).toFixed(2)
    attr(jaw,'d','M31 39V'+corner+'l3 3h20l3 -3V39')
    attr(ears,'d','M27 32H23V'+(20-earL).toFixed(2)+'M61 32H65V'+(20-earR).toFixed(2))
    // Change the aperture geometrically so the inherited 1.85 stroke stays uniform.
    const open=Math.max(0,Math.min(1.26,opening))
    const lid=+(31-7*open).toFixed(2), bottom=(31-2.25*open).toFixed(2)
    const ryEye=Math.max(0.01,4.5*open).toFixed(2)
    const eye=x=>'M'+x+' '+lid+'V'+bottom+'A4.5 '+ryEye+' 0 0 0 '+(x+9)+' '+bottom+'V'+lid
    attr(eyes,'opacity',smooth((open-0.18)/0.24).toFixed(2))
    attr(eyes,'d',eye(31)+eye(48))
    const shut=smooth((0.58-open)/0.32)
    const bars=shut ? 'M'+(31+shut).toFixed(2)+' '+lid+'H'+(44-4*shut).toFixed(2)+
      'M'+(44+4*shut).toFixed(2)+' '+lid+'H'+(57-shut).toFixed(2) : 'M31 '+lid+'H57'
    attr(brow,'d',bars+'M44 '+Math.min(29,lid)+'V34.75H46.75')
    const ledge=(Math.min(lid,24)+dip).toFixed(2)
    attr(shell,'d','M27 39V'+ledge+'H31V20L35 16H53L57 20V'+ledge+'H61V39Z')
    attr(perk,'opacity',rays.toFixed(2))
    move(perk,'translate(1 '+(-earL).toFixed(2)+')')
    function wrist(el,i) {
      const angle=angles[i]
      const arc=Math.sin(Math.PI*clamp((angle-16)/78))**2
      const follow=Math.sin(Math.PI*clamp((angle-56)/45))**2
      const spread=2+10.8*arc+3.3*follow
      const x=i?76+spread:12-spread
      const y=heights[i]+5.5*arc+5.4*follow
      move(el,'translate('+x.toFixed(2)+' '+y.toFixed(2)+') '+(i?'scale(-1 1) ':'')+'rotate('+angle.toFixed(2)+')')
    }
    wrist(left,0)
    wrist(right,1)
    zs.forEach((z,i)=>{
      const elapsed=age-320-i*2050
      const phase=still ? (i+0.35)/2 : clamp((elapsed%4100)/3450)
      const opacity=clamp(phase/0.1)*clamp((1-phase)/0.19)
      attr(z,'opacity',asleep?opacity.toFixed(2):0)
      if(!asleep) return
      const x=58+22*phase-1.4*phase*(1-phase)
      const y=11-19.5*phase
      const size=4.2+5.6*phase
      const x1=x.toFixed(2), x2=(x+size).toFixed(2)
      attr(z,'d','M'+x1+' '+y.toFixed(2)+'H'+x2+'L'+x1+' '+(y+size).toFixed(2)+'H'+x2)
    })
    if(!still) request()
  }
  if ('IntersectionObserver' in window) {
    new IntersectionObserver(([entry])=>{
      visible=entry.isIntersecting
      if(visible) request()
    }).observe(root)
  }
  document.addEventListener('visibilitychange',request)
  reduced.addEventListener('change',request)
  draw(start)
  return {setAwake,listen,cue,stop,firstHit,get playing(){return state==='play'}}
}

// Each tap has a pitched body and short overtones. The kit's cowbell
// has strong modes near 555, 826 and 1111 Hz.
const powerTones={
  // A rounded electronic tom with a little pitch scoop.
  blip:{notes:[277,415,659],level:.12,bend:.76,attack:.003,
    partials:[[1,1,.084],[2,.15,.047],[3,.06,.024]]},
};

function playPower(context,output,tone,on,start,step){
  const voice=powerTones[tone];
  const bus=context.createGain();
  bus.connect(output);
  const oscillators=[];
  for(let i=0;i<3;i++){
    const pitch=voice.notes[on?i:2-i];
    const at=start+step*i;
    // Give the landing tone a slightly longer tail.
    const accent=[.84,.76,1][i]*(on?1:.87);
    for(const [ratio,level,tail] of voice.partials){
      const osc=context.createOscillator(),env=context.createGain();
      const frequency=pitch*ratio;
      const end=at+tail*(i===2?1.5:1);
      osc.frequency.setValueAtTime(frequency*voice.bend,at);
      osc.frequency.exponentialRampToValueAtTime(frequency,at+Math.min(.014,tail*.4));
      env.gain.setValueAtTime(0,at);
      env.gain.linearRampToValueAtTime(voice.level*level*accent,at+voice.attack);
      env.gain.exponentialRampToValueAtTime(.00004,end);
      env.gain.linearRampToValueAtTime(0,end+.003);
      osc.connect(env).connect(bus);
      osc.start(at);
      osc.stop(end+.004);
      oscillators.push(osc);
    }
  }
  let left=oscillators.length;
  for(const osc of oscillators) osc.onended=()=>{if(!--left) bus.disconnect();};
  // Reverse the switch mid-sound without leaving any queued notes behind.
  return ()=>{
    if(!left)return;
    const now=context.currentTime;
    bus.gain.setValueAtTime(1,now);
    bus.gain.linearRampToValueAtTime(0,now+.006);
    for(const osc of oscillators) osc.stop(now+.007);
  };
}

function createPowerSound(context,kit){
  let cancel;
  function quiet(){
    cancel?.();
    cancel=null;
  }
  function play(on){
    quiet();
    if(!context)return;
    const step=parseFloat(getComputedStyle(kit).getPropertyValue('--wire-step'))/1000;
    // The tip nears the socket ~100 ms into the rise. It pulls free earlier.
    const wires=kit.querySelector('.robot-wires').offsetWidth && !reducedMotion.matches;
    const delay=wires ? (on ? .100 : .040) : .008;
    const at=context.currentTime+Math.max(.005,delay-(context.outputLatency||0));
    cancel=playPower(context,Howler.masterGain||context.destination,'blip',on,at,step);
  }
  return {play,quiet};
}

// The regular kit keeps using Howler until the player enables the partner.
// While it is on, both sides share the v10 mix and a single Web Audio clock.
const toggle = document.getElementById('robodrummer');
const status = toggle.querySelector('#robot-status');
const announcement = document.getElementById('robot-announcement');
const track = toggle.querySelector('.robot-track');
const kit = toggle.closest('.drum-machine__section');
const modelURL = document.currentScript.dataset.model;
const audio = Howler.ctx;
const pads = new Map([...kit.querySelectorAll('.drum-machine__item-key')].map(key =>
  [key.id.slice(4),key.closest('button')]));
const voices = ['closed','open','cymbal','cowbell'];
const bell = pads.get('cowbell');
const reducedMotion = matchMedia('(prefers-reduced-motion: reduce)');
const face = createFace(toggle, audio || {currentTime:0});
const power=createPowerSound(audio,kit);
const sounding = new Set();
const lamps = new Map();
let active=false, oldBell, engine, player, beatTimer, sleepTimer, pending=[];
let loadState='idle', retries=0;
if (!audio) toggle.disabled=true;

function updateStatus(){
  const notice = !active && loadState==='failed' ? 'RETRY' : active && loadState==='slow' ? 'LOADING...' : '';
  const text = notice || (!active ? 'OFF' : face.playing && player?.period ? Math.round(60/player.period)+' BPM'
    : player || pending.length ? 'LISTENING...' : 'WAITING...');
  if(status.textContent===text) return;
  status.textContent=text;
  status.style.setProperty('--status-chars',text.length);
  status.toggleAttribute('data-notice',!!notice);
  // Announce download issues without reading every BPM change aloud.
  const message = notice==='RETRY' ? 'Robo Drummer could not load. Switch on to retry.'
    : notice ? 'Loading Robo Drummer.' : '';
  if(announcement.textContent!==message) announcement.textContent=message;
}

async function load(){
  // Rapid off/on switches share one download. An off switch stays off
  // regardless of how the request finishes.
  if(loadState==='pending'||loadState==='slow') return;
  loadState='pending';
  const controller=new AbortController();
  const slow=setTimeout(()=>{loadState='slow'; updateStatus();},400);
  let deadline;
  const timeout=new Promise((_,reject)=>{
    deadline=setTimeout(()=>reject(new Error('Robo Drummer load timed out')),15000);
  });
  const samples=new Map();
  const decode=async name=>{
    const response=await fetch('/sounds/'+name+'.wav',{signal:controller.signal});
    if(!response.ok) throw new Error('Missing drum sample '+name);
    samples.set(name,await audio.decodeAudioData(await response.arrayBuffer()));
  };
  try{
    // A failed import may be remembered for the lifetime of the page.
    const url=new URL(modelURL,document.baseURI);
    if(retries) url.searchParams.set('retry',retries);
    const resources=Promise.all([import(url.href),...Array.from(pads.keys(),decode)]);
    // import() cannot be aborted. Only the winning request can install an engine.
    const [model]=await Promise.race([resources,timeout]);
    if(typeof model.ExpressiveDrummer!=='function'||typeof model.PartnerDrummer!=='function')
      throw new Error('Invalid Robo Drummer module');
    engine={model,samples,mix:createMix(audio)};
    loadState='idle';
  }catch(error){
    controller.abort();
    retries++;
    loadState=active?'failed':'idle';
    if(active) enable(false,false);
    console.error(error);
    return;
  }finally{
    clearTimeout(slow);
    clearTimeout(deadline);
    toggle.removeAttribute('aria-busy');
  }
  if(!active) return;
  const queued=pending;
  pending=[];
  for(const [name,time] of queued) if(audio.currentTime-time<4) tap(name,time);
  if(!player) face.stop();
  updateStatus();
}

function sound(name,time,level,robot) {
  const src=audio.createBufferSource(), gain=audio.createGain();
  src.buffer=engine.samples.get(name);
  gain.gain.value=.6*level;
  src.connect(gain).connect(engine.mix);
  src.start(time);
  if(!robot) return;
  face.cue(name,time);
  const flash=setTimeout(()=>{
    if(!face.playing){
      face.firstHit();
      updateStatus();
    }
    const pad=pads.get(name);
    if(pad===bell) bell.classList.remove('hidden');
    // Reuse the manual strike's animation and its animationend cleanup.
    // A second stroke can land before the previous wiggle finishes.
    if(!reducedMotion.matches){
      const glyph=pad.querySelector('.drum-machine__item-glyph');
      glyph.classList.add('sound-played-glyph');
      for(const animation of glyph.getAnimations()){
        if(animation.animationName) animation.currentTime=0;
      }
    }
    clearTimeout(lamps.get(pad));
    pad.classList.add('lit');
    lamps.set(pad,setTimeout(()=>pad.classList.remove('lit'),110));
  }, Math.max(0,(time-audio.currentTime)*1000));
  const hit={src,flash};
  sounding.add(hit);
  src.onended=()=>{ clearTimeout(flash); sounding.delete(hit); };
}

function stop(){
  clearInterval(beatTimer);
  beatTimer=null;
  player=null;
  pending=[];
  for(const {src,flash} of sounding){
    clearTimeout(flash);
    src.stop();
  }
  sounding.clear();
  for(const [pad,timer] of lamps){
    clearTimeout(timer);
    pad.classList.remove('lit');
  }
  lamps.clear();
  face.stop();
  updateStatus();
}

// Only enabling the switch and human strikes count as activity. The beat
// can expire sooner, so keep this timer independent of the audio clock.
function resetSleepTimer(){
  clearTimeout(sleepTimer);
  if(active) sleepTimer=setTimeout(()=>{
    stop();
    face.setAwake(false);
  },5000);
}

function tick(){
  if(!player || audio.currentTime>=player.expires) return stop();
  if(player.period) player.advance(audio.currentTime,(name,time,gain)=>sound(name,time,gain,true));
}

function tap(name,time){
  if(player && time>=player.expires) stop();
  if(!player){
    player=new engine.model.ExpressiveDrummer({
      seed:crypto.getRandomValues(new Uint32Array(1))[0],
      accents:true,
      dynamics:true
    });
    face.listen(player);
  }
  const wasLocked=!!player.period;
  player.tap(name,time);
  updateStatus();
  // Expire even a single tap, before there is a tempo to advance.
  if(!beatTimer) beatTimer=setInterval(tick,22);
  if(!wasLocked && player.period) tick();
}

kit.addEventListener('drumstrike',event=>{
  if(!active) return;
  const name=event.detail;
  if(voices.includes(name)){ event.preventDefault(); return; }
  resetSleepTimer();
  if(audio.state!=='running') audio.resume();
  // These hits bypass Howl.play(), so renew its idle timeout on each tap.
  // Otherwise a timer left by the last manual hit can suspend a live take.
  Howler._autoSuspend?.();
  const time=audio.currentTime;
  if(!engine){
    // Let the ordinary pads sound immediately during a cold model download.
    pending.push([name,time]);
    if(pending.length>96) pending.shift();
    face.listen();
    updateStatus();
    return;
  }
  sound(name,time,1,false);
  event.preventDefault();
  tap(name,time);
});

function enable(value,userInitiated=true){
  if(value===active || !audio) return;
  active=value;
  stop();
  toggle.setAttribute('aria-checked',String(value));
  kit.classList.toggle('paired',value);
  if(value) oldBell=bell.classList.contains('hidden');
  bell.classList.toggle('hidden',value || oldBell);
  for(const name of voices){
    const pad=pads.get(name);
    pad.disabled=value;
    pad.classList.remove('drum-machine__item--touched');
    pad.querySelector('.drum-machine__item-key').classList.remove('key-pressed-hold','sound-played');
    if(value) pad.removeAttribute('aria-keyshortcuts');
    else pad.setAttribute('aria-keyshortcuts',pad.querySelector('.drum-machine__item-key').textContent);
  }
  face.setAwake(value);
  resetSleepTimer();
  if(userInitiated){
    if(audio.state!=='running') audio.resume();
    power.play(value);
  }else power.quiet();
  if(!value){
    toggle.removeAttribute('aria-busy');
    return;
  }
  if(engine) return;
  toggle.setAttribute('aria-busy','true');
  load();
}

function pauseKit(){power.quiet();stop();}
document.addEventListener('visibilitychange',()=>{if(document.hidden) pauseKit();});
window.addEventListener('pagehide',pauseKit);

// The switch is a single accessible target, including the portrait.
let drag, dragged=false;
toggle.addEventListener('pointerdown',e=>{
  if(!e.isPrimary || e.button!==0) return;
  // Playing a key after a mouse toggle should not focus the switch.
  if(e.pointerType==='mouse') e.preventDefault();
  dragged=false;
  drag={id:e.pointerId,x:e.clientX,travel:track.offsetWidth-track.offsetHeight};
  toggle.setPointerCapture(e.pointerId);
});
toggle.addEventListener('pointermove',e=>{
  if(e.pointerId!==drag?.id) return;
  const dx=e.clientX-drag.x;
  if(Math.abs(dx)<5 && !dragged) return;
  dragged=true;
  toggle.style.setProperty('--thumb',Math.max(0,Math.min(drag.travel,(active?drag.travel:0)+dx))+'px');
});
function release(e){
  if(e.pointerId!==drag?.id) return;
  const dx=e.clientX-drag.x;
  drag=null;
  toggle.style.removeProperty('--thumb');
  if(e.type==='pointerup' && Math.abs(dx)>=8){ dragged=true; enable(dx>0); }
}
for(const type of ['pointerup','pointercancel','lostpointercapture']) toggle.addEventListener(type,release);
toggle.addEventListener('click',e=>{
  if(!dragged || !e.detail) enable(!active);
  dragged=false;
});
toggle.addEventListener('keydown',e=>{
  if(e.key!=='ArrowLeft' && e.key!=='ArrowRight') return;
  e.preventDefault();
  enable(e.key==='ArrowRight');
});

})();
