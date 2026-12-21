(() => {
function limitDrums(context, master) {
  // Map ±4 into the waveshaper's ±1 input range. The curve restores unity
  // gain up to the soft knee at .78, with no lookahead on the player's taps.
  const mix = context.createGain();
  mix.gain.value = .25;
  const shaper = context.createWaveShaper();
  shaper.curve = Float32Array.from({length: 8193}, (_,i) => {
    const x = (i - 4096) / 1024;
    const excess = Math.abs(x) - .78;
    return excess <= 0 ? x : Math.sign(x) * (.78 + .20 * Math.tanh(excess / .20));
  });
  // Use the same output even during model loading and Howl fallback playback.
  master.disconnect();
  master.connect(mix).connect(shaper).connect(context.destination);
}
// A drum shortcut can turn :focus-visible back on for the last clicked
// button. Keep native focus and the tab order, but wait for navigation.
document.addEventListener('pointerdown',()=>{
  document.documentElement.toggleAttribute('data-pointer-focus',true);
},true);
document.addEventListener('keydown',event=>{
  if(event.key==='Tab'||event.key==='Enter'||event.key===' '||event.key.startsWith('Arrow'))
    document.documentElement.removeAttribute('data-pointer-focus');
},true);

// Pocket head + hand A, driven by the live clock and scheduled strokes.
function createFace(root, audio) {
  const get = id => root.querySelector('#a-'+id)
  const [head,ears,jaw,eyes,brow,perk,left,right] =
    ['head','ears','jaw','eyes','brow','perk','left','right'].map(get)
  const zs = [...get('zs').children]
  const features=get('features'), shell=get('case')
  const reduced = matchMedia('(prefers-reduced-motion: reduce)')
  const pose = {
    sleep:[-2,-8,0,-4,-4,106,106,42,42],
    idle:[0,0,1,0,0,13,13,47,47],
    listen:[-1.1,-8.5,1.082,6.2,0.9,-10,17,45,48],
    play:[-4,0,1,0,0,24,22,42,42]
  }
  const frames = pose.sleep.slice()
  const leftTipX=23
  const kinds = {r:[0,153],t:[1,265],y:[1,352],u:[1,178]}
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
  // A short outward wipe. The center leads the mirrored pair by about one frame.
  let signalAt=-Infinity, signalSpan=1, signalTop=Infinity, followHead=false
  function emit(at,span,follow){
    signalAt=at
    signalSpan=span
    signalTop=Infinity
    followHead=follow
  }
  function sweep(now,tip,y){
    const t=(now-signalAt)/signalSpan
    if(t<=0||t>=1){
      attr(perk,'opacity',0)
      return
    }
    // Leave the light at its high point while the antenna springs back down.
    const offset=followHead ? 0 : y
    signalTop=Math.min(signalTop,tip+offset)
    move(perk,'translate('+leftTipX+' '+(signalTop-offset).toFixed(2)+')')
    const outer=smooth(t/0.36), inner=smooth((t-0.55)/0.39)
    const wingOut=smooth((t-0.06)/0.36), wingIn=smooth((t-0.61)/0.39)
    const x=((8+5*wingIn)*Math.SQRT1_2).toFixed(2), end=((8+5*wingOut)*Math.SQRT1_2).toFixed(2)
    const mid='M0 -'+(8+5*inner).toFixed(2)+'V-'+(8+5*outer).toFixed(2)
    attr(perk,'d','M-'+x+' -'+x+'L-'+end+' -'+end+mid+'M'+x+' -'+x+'L'+end+' -'+end)
    attr(perk,'opacity',1)
  }
  const instrument = {closed:'r',open:'t',cymbal:'y',cowbell:'u'}
  let mode='sleep', start=performance.now(), last=start, wake=-2000
  let hits=[], beat=0, fast=0, half=0, nodWeight=0, hasClock=false, frame
  let state='sleep', clock=null, visible=true
  let previous, shown, release
  const heard=[]
  let lastTap=-Infinity, perkAt=-Infinity, reaction=null
  root.dataset.pose=state

  function request(){
    if (!frame && visible && !document.hidden) frame=requestAnimationFrame(draw)
  }
  function setAwake(awake){
    lastTap=-Infinity
    state=awake?'idle':'sleep'
    request()
  }
  function clearReactions(){
    heard.length=0
    perkAt=-Infinity
    reaction=null
  }
  // A live input can arrive before the model loads or cause a return to listening.
  // Only the original input gets a gesture, never the model's queued replay.
  function react(name,at){
    const gap=at-lastTap
    lastTap=at
    if(state!=='listen'||reduced.matches) return
    if(gap>1260 && at-signalAt>650){
      perkAt=at
      emit(at+27,414,true)
    }
    heard.push({name,at})
    request()
  }
  function pulseSum(now,name,rise,hold,fall,delay=0){
    // Combine rolls without stacking multiple full-strength displacements.
    let rest=1
    for(const hit of heard) if(hit.name===name)
      rest*=1-pulse(now-hit.at-delay,rise,hold,fall)
    return 1-rest
  }
  function listenMotion(now){
    while(heard.length && now-heard[0].at>=580) heard.shift()
    if(!heard.length) return null
    const kick=pulseSum(now,'kick',66,8,200)-.127*pulseSum(now,'kick',75,0,138,232)
    const snap=pulseSum(now,'snare',47,12,167)-.16*pulseSum(now,'snare',69,0,108,182)
    const echo=pulseSum(now,'snare',65,0,163,44)
    const clap=pulseSum(now,'clap',58,44,217)
    const up=pulse(now-perkAt,108,44,355)
    return {
      x:-.42*up, y:2.94*kick-1.18*clap-.72*up,
      tilt:-1.78*snap-1.3*up+.92*kick,
      earL:5.9*snap+2.44*up-.78*kick, earR:1.22*clap+.88*echo,
      dip:.51*kick-.24*clap, opening:.05*up+.177*clap-.089*kick
    }
  }
  function stop(){
    // Keep the pose we actually drew, including the nod and any stroke in flight.
    // A cancelled cue must never fire, even if its windup was already visible.
    if(shown && !reduced.matches) release={from:shown, previous}
    previous=shown=null
    clearReactions()
    hasClock=false
    nodWeight=0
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
    heard.length=0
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
    if(still){
      previous=shown=release=null
      clearReactions()
    }
    const seconds=audio.currentTime
    const delta=Math.max(0,Math.min(100,now-last))
    last=now
    const locked=state==='play' && !!clock?.period && !clock.listening11 && seconds<clock.expires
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
      if(mode==='sleep' && state==='idle'){
        wake=now
        emit(now+48,322,false)
      }
      mode=state
      root.dataset.pose=mode
      start=now
    }
    const age=Math.max(0,now-start)
    if(locked){
      const follow=1-Math.exp(-delta/110)
      fast=mix(fast,smooth((bpm-106)/86),follow)
      // Keep nods on the quarter in three so they don't alternate across bars.
      half=mix(half,clock.meter14===3?0:0.84*smooth((bpm-136)/47),follow)
    }
    nodWeight=mix(nodWeight,locked?1:0,1-Math.exp(-delta/90))
    const asleep=mode==='sleep', attentive=mode==='listen'
    // During release the blend itself handles the move to idle.
    const alpha=still || (release && mode==='idle') ? 1 : 1-Math.exp(-delta/(asleep?175:52))
    pose[mode].forEach((target,i)=>{
      const v=mix(frames[i],target,alpha)
      frames[i]=Math.abs(v-target)<0.001?target:v
    })
    let [y,tilt,opening,earL,earR,l,r,ly,ry]=frames
    let x=0, gap=0, dip=0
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
      }else if(!attentive){
        // Keep the live quarter-note clock. Gradually lean into every other beat at fast tempos.
        const ms=period*1000 || 600
        const phase=beat-13/ms
        const roll=Math.PI*(phase-0.09)
        const bob=t=>mix(nod(t,0.64),nod(t/2,0.58),half)
        const weight=nodWeight*(1-0.18*fast)
        y+=weight*(5.8*bob(phase)-2.35)
        dip=0.62*weight*(1.45*bob(phase-18/ms)-0.55)
        tilt+=nodWeight*1.65*Math.cos(roll)
        x=nodWeight*0.64*Math.sin(roll+0.62)
      }
      y-=4.3*pop
      opening+=0.24*pop
      earL+=3.9*pop
      earR+=3.9*pop
      // Ease into the moving destination before applying fresh cues, so a
      // quick restart still lands its first hit at full strength on the beat.
      if(release){
        const {from,previous:prev}=release
        const elapsed=Math.max(0,now-from.now)
        const dt=prev ? from.now-prev.now : 0
        const invDt=dt>0 && dt<=64 ? 1/dt : 0
        const t=clamp(elapsed/250), fade=smooth(t)
        const carry=elapsed*(1-t)**3
        function coast(key,target,limit){
          const speed=prev ? (from[key]-prev[key])*invDt : 0
          return mix(from[key],target,fade)+carry*Math.max(-limit,Math.min(limit,speed))
        }
        x=coast('x',x,0.01)
        y=coast('y',y,0.06)
        tilt=coast('tilt',tilt,0.035)
        dip=mix(from.dip,dip,fade)
        gap=mix(from.gap,gap,fade)
        opening=mix(from.opening,opening,fade)
        earL=mix(from.earL,earL,fade)
        earR=mix(from.earR,earR,fade)
        // Keep an existing rebound moving. Bound its initial slope so a
        // fast downstroke can't overshoot or turn into a second strike.
        const u=clamp(elapsed/185)
        function rebound(key,i,end){
          const start=from[key][i]
          const distance=end-start
          const speed=prev ? (start-prev[key][i])*invDt : 0
          const slope=distance ? 3*clamp(185*speed/(3*distance)) : 0
          return mix(start,end,smooth(u)+slope*u*(1-u)**2)
        }
        for(let i=0;i<2;i++){
          angles[i]=rebound('angles',i,angles[i])
          heights[i]=rebound('heights',i,heights[i])
        }
        if(t===1) release=null
      }
      // Ease out only the last visible reaction. The first scheduled stroke
      // and the playing clock still land at full strength, on time.
      if(attentive) reaction=listenMotion(now)
      if(reaction){
        const amount=attentive ? 1 : 1-smooth(age/100)
        x+=amount*reaction.x
        y+=amount*reaction.y
        tilt+=amount*reaction.tilt
        dip+=amount*reaction.dip
        earL+=amount*reaction.earL
        earR+=amount*reaction.earR
        opening+=amount*reaction.opening
        if(!amount) reaction=null
      }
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
        if(h.key==='u') earR+=4.3*reaction
        if(h.key==='t') earR+=3.1*reaction
      }
    }
    if(!still && (mode==='play'||attentive)){
      previous=shown
      shown={now,x,y,tilt,dip,gap,opening,earL,earR,angles,heights}
    }
    hits=hits.filter(h=>now-h.at<h.duration*1.3+50)
    move(head,'translate('+x.toFixed(2)+' '+y.toFixed(2)+') rotate('+tilt.toFixed(2)+' 44 41)')
    move(features,'translate(0 '+dip.toFixed(2)+')')
    const corner=(43.5+gap).toFixed(2)
    attr(jaw,'d','M31 39V'+corner+'l3 3h20l3 -3V39')
    const leftTipY=(20-earL).toFixed(2)
    attr(ears,'d','M27 32H'+leftTipX+'V'+leftTipY+'M61 32H65V'+(20-earR).toFixed(2))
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
    if(still||asleep) signalAt=-Infinity
    sweep(now,20-earL,y)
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
      const y=7-19.5*phase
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
  return {setAwake,listen,react,cue,stop,firstHit,get playing(){return state==='play'}}
}

// Each tap has a pitched body and short overtones. The kit's cowbell
// has strong modes near 555, 826 and 1111 Hz.
const powerTones={
  // A rounded electronic tom with a little pitch scoop.
  // U adds the octave of T, close to the cowbell's 826 Hz mode.
  blip:{notes:[277,415,659,830],level:.12,bend:.76,attack:.003,
    partials:[[1,1,.084],[2,.15,.047],[3,.06,.024]]},
};

function playPower(context,output,tone,on,start,step,last=2){
  const voice=powerTones[tone];
  const bus=context.createGain();
  bus.connect(output);
  const oscillators=[];
  for(let i=0;i<=last;i++){
    const pitch=voice.notes[on?i:last-i];
    const at=start+step*i;
    // Give the landing tone a slightly longer tail.
    const accent=(i===last ? 1 : i===0 ? .84 : .76)*(on?1:.87);
    for(const [ratio,level,tail] of voice.partials){
      const osc=context.createOscillator(),env=context.createGain();
      const frequency=pitch*ratio;
      const end=at+tail*(i===last?1.5:1);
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
    const style=getComputedStyle(kit);
    const step=parseFloat(style.getPropertyValue('--wire-step'))/1000;
    const last=Number(style.getPropertyValue('--last-wire'))||2;
    // Start with the first moving wire. Leave one short scheduling margin
    // for the oscillators, even if the audio clock has only just started.
    const at=context.currentTime+.005;
    cancel=playPower(context,Howler.masterGain||context.destination,'blip',on,at,step,last);
  }
  return {play,quiet};
}

const toggle = document.getElementById('robodrummer');
const status = toggle.querySelector('#robot-status');
const announcement = document.getElementById('robot-announcement');
const track = toggle.querySelector('.robot-track');
const kit = toggle.closest('.drum-machine__section');
const modelURL = document.currentScript.dataset.model;
const audio = Howler.ctx;
if (audio && Howler.masterGain) limitDrums(audio, Howler.masterGain);
const pads = new Map([...kit.querySelectorAll('.drum-machine__item-key')].map(key =>
  [key.id.slice(4),key.closest('button')]));
const voices = ['closed','open','cymbal','cowbell'];
const bell = pads.get('cowbell');
// Page-scoped discovery. Only completed, active accompaniment counts.
// Changing the sound of one closed hat here keeps it out of the model's
// history, so the reveal can't turn into evidence for a cowbell pattern.
class FirstBell {
  elapsed=0;
  scores=[];
  previous=null;

  pause(){
    this.previous=null;
    this.scores.length=0;
  }

  consider(d,name,time,gain){
    const p=d.period, estimate=d.bellScore;
    if(!p||d.listening11||d.enter12||d.step!==estimate?.step||time-d.last>1.35*p)return null;
    const eligible=name==='closed'&&!(d.step&1)&&gain>=.16;
    const score=eligible?Math.log(Math.max(1e-8,estimate.prob))+
      1.35*gain+.8*estimate.strength:null;
    let use=false;
    if(eligible&&this.elapsed>=5&&this.scores.length>=5){
      // Prefer the strongest bell candidates within THIS groove. Relax
      // the percentile over actual playing time, never on a wall timer.
      const higher=this.scores.filter(v=>v>score).length;
      const fraction=Math.min(1,(this.elapsed-5)/15);
      use=higher<=fraction*fraction*this.scores.length;
    }
    return {time,p,score,level:use?.22*estimate.strength:0};
  }

  heard(note){
    if(!note){this.previous=null;return;}
    const {time,p,score}=note;
    if(this.previous!=null&&time>this.previous&&time-this.previous<=1.75*p){
      this.elapsed+=time-this.previous;
    }
    this.previous=time;
    if(score!=null){
      this.scores.push(score);
      if(this.scores.length>20)this.scores.shift();
    }
  }
}

const firstBell = new FirstBell();
const reducedMotion = matchMedia('(prefers-reduced-motion: reduce)');
const face = createFace(toggle, audio || {currentTime:0});
const power=createPowerSound(audio,kit);
const sounding = new Set();
const lamps = new Map();
let active=false, engine, player, beatTimer, sleepTimer, pending=[];
let loadState='idle', retries=0;
if (!audio) toggle.disabled=true;

function updateStatus(){
  const notice = !active && loadState==='failed' ? 'RETRY' : active && !engine ? 'LOADING...' : '';
  const playing = active && !notice && face.playing && player?.period;
  const label = notice || (!active ? 'OFF' : playing
    ? Math.round(60/player.period)+' BPM' : 'LISTENING...');
  const triple = playing && player.meter14===3;
  const text = triple ? label+' ¾' : label;
  if(status.textContent===text) return;
  if(triple){
    const fraction=document.createElement('span');
    fraction.className='meter';
    fraction.textContent='¾';
    fraction.setAttribute('aria-hidden','true');
    status.replaceChildren(label+' ',fraction);
    status.setAttribute('aria-label',label+', three four time');
  }else{
    status.textContent=label;
    status.removeAttribute('aria-label');
  }
  status.toggleAttribute('data-ellipsis',text.endsWith('...'));
  status.style.setProperty('--status-chars',triple ? label.length+3 : label.length);
  status.toggleAttribute('data-notice',!!notice);
  // Announce download issues without reading every BPM change aloud.
  const message = notice==='RETRY' ? 'Robo Drummer could not load. Switch on to retry.'
    : notice ? 'Loading Robo Drummer.' : '';
  if(announcement.textContent!==message) announcement.textContent=message;
}

// Start with the pads, independently of the model. A retry only needs
// missing buffers. A slow model must never hold up the manual sounds.
const samples=new Map();
let kitLoad;
function loadSamples(){
  if(kitLoad) return kitLoad;
  const controller=new AbortController();
  const ready=Promise.all(Array.from(pads.keys(),async name=>{
    if(samples.has(name)) return;
    const response=await fetch('/sounds/'+name+'.wav',{signal:controller.signal});
    if(!response.ok) throw new Error('Missing drum sample '+name);
    const buffer=await audio.decodeAudioData(await response.arrayBuffer());
    if(!controller.signal.aborted) samples.set(name,buffer);
  }));
  return kitLoad={ready,controller};
}
if(audio) loadSamples().ready.catch(()=>{}); // load() handles a failed preload.

async function load(){
  // The idle preload and any early or repeated toggles share one request.
  if(engine || loadState==='pending') return;
  loadState='pending';
  const files=loadSamples();
  let deadline;
  const timeout=new Promise((_,reject)=>{
    deadline=setTimeout(()=>reject(new Error('Robo Drummer load timed out')),15000);
  });
  try{
    // A failed import may be remembered for the lifetime of the page.
    const url=new URL(modelURL,document.baseURI);
    if(retries) url.searchParams.set('retry',retries);
    const resources=Promise.all([import(url.href),files.ready]);
    // import() cannot be aborted. Only the winning request can install an engine.
    const [model]=await Promise.race([resources,timeout]);
    if(typeof model.ExpressiveDrummer!=='function'||typeof model.PartnerDrummer!=='function')
      throw new Error('Invalid Robo Drummer module');
    engine=model;
    loadState='idle';
  }catch(error){
    files.controller.abort();
    kitLoad=null;
    retries++;
    loadState=active?'failed':'idle';
    // A background failure stays silent. The first press retries the import.
    if(active){
      enable(false,false);
      console.error(error);
    }
    return;
  }finally{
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

// In WebKit an outstanding import can delay the page's load event. Start
// background work just after load. An early switch press goes straight in.
function warmKit(){
  const preload=()=>{ if(!retries) load(); };
  if(window.requestIdleCallback) window.requestIdleCallback(preload,{timeout:350});
  else requestAnimationFrame(()=>setTimeout(preload,0));
}
if(audio){
  if(document.readyState==='complete') warmKit();
  else window.addEventListener('load',warmKit,{once:true});
}

const robotDelaySeconds = 0.001;
function sound(name,beatTime,level) {
  const time = beatTime + robotDelaySeconds;
  const hidden=bell.classList.contains('hidden');
  const opportunity=hidden?firstBell.consider(player,name,beatTime,level):null;
  if(opportunity?.level&&!Array.from(sounding).some(hit=>hit.bell)){
    name='cowbell';
    level=opportunity.level;
  }
  const src=audio.createBufferSource(), gain=audio.createGain();
  src.buffer=samples.get(name);
  gain.gain.value=level;
  src.connect(gain).connect(Howler.masterGain);
  src.start(time);
  face.cue(name,time);
  const flash=setTimeout(()=>{
    if(!face.playing){
      face.firstHit();
      updateStatus();
    }
    const pad=pads.get(name);
    if(pad===bell) bell.classList.remove('hidden');
    else if(hidden) firstBell.heard(opportunity);
    // Reuse the manual strike's animation and its animationend cleanup.
    // A second stroke can land before the previous wiggle finishes.
    if(!reducedMotion.matches){
      const glyph=pad.querySelector('.drum-machine__item-glyph');
      if(!glyph.classList.contains('sound-played-glyph')) glyph.classList.add('sound-played-glyph');
      else for(const animation of glyph.getAnimations?.() ?? []){
        if(animation.animationName==='wiggle') animation.currentTime=0;
      }
    }
    clearTimeout(lamps.get(pad));
    pad.classList.add('lit');
    lamps.set(pad,setTimeout(()=>pad.classList.remove('lit'),110));
  }, Math.max(0,(time-audio.currentTime)*1000));
  const hit={src,flash,time,bell:name==='cowbell'};
  sounding.add(hit);
  src.onended=()=>{ clearTimeout(flash); sounding.delete(hit); };
}

function stop(){
  firstBell.pause();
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

// iOS can silence ambient Web Audio with the ringer. Request media playback
// only on a strike or committed switch change, never during preload or scroll.
let canRoutePlayback='audioSession' in navigator &&
  (navigator.maxTouchPoints>0 || matchMedia('(any-pointer: coarse)').matches);
let kitSession;
function startKitAudio(){
  if(canRoutePlayback && !kitSession){
    try{
      const session=navigator.audioSession;
      if(session?.type==='auto'){
        session.type='playback';
        kitSession=session;
      }
    }catch{
      // A restricted web view can expose the API but reject the change.
      canRoutePlayback=false;
    }
  }
  if(audio.state!=='running') audio.resume();
}

function releasePlayback(){
  if(!kitSession) return;
  try{
    if(kitSession.type==='playback') kitSession.type='auto';
  }catch{}
  kitSession=null;
}

// Keep one idle timeout for the manual kit and the robot. The beat can
// expire sooner, so keep it independent of the audio clock.
function resetSleepTimer(){
  clearTimeout(sleepTimer);
  if(active || kitSession) sleepTimer=setTimeout(()=>{
    if(active){
      stop();
      face.setAwake(false);
    }
    releasePlayback();
  },5000);
}

function tick(){
  if(!player || audio.currentTime>=player.expires) return stop();
  if(player.period) player.advance(audio.currentTime,sound);
}

function tap(name,time){
  if(player && time>=player.expires) stop();
  if(!player){
    player=new engine.ExpressiveDrummer({
      seed:crypto.getRandomValues(new Uint32Array(1))[0],
      meter:'auto',
      feel:'hybrid',
      variation:'wild',
      accents:true,
      dynamics:true
    });
    face.listen(player);
  }
  const wasLocked=!!player.period;
  const previousTempo=player.tempoRevision;
  player.tap(name,time);
  if(player.tempoRevision!==previousTempo){
    firstBell.pause();
    // Retire the old grid's queued replies. Let audible cymbals ring out.
    // The new clock already heard the transition taps. The first audible
    // reply switches LISTENING back to the new BPM.
    const now=audio.currentTime;
    for(const hit of sounding){
      clearTimeout(hit.flash);
      if(hit.time>now) hit.src.stop();
    }
    face.stop();
    face.listen(player);
  }
  updateStatus();
  // Expire even a single tap, before there is a tempo to advance.
  if(!beatTimer) beatTimer=setInterval(tick,22);
  if(!wasLocked && player.period) tick();
}

kit.addEventListener('drumstrike',event=>{
  if(!audio) return;
  const name=event.detail;
  if(active && voices.includes(name)){ event.preventDefault(); return; }
  startKitAudio();
  const time=audio.currentTime;
  const buffer=samples.get(name);
  if(buffer){
    // Queue immediately, even while a suspended context is waking. Keep
    // model inference, DOM updates and timer bookkeeping after start().
    const src=audio.createBufferSource();
    src.buffer=buffer;
    src.connect(Howler.masterGain);
    src.start(time);
    event.preventDefault();
  }
  // These hits bypass Howl.play(), so renew its idle timeout on each tap.
  // Otherwise a timer left by the last manual hit can suspend a live take.
  Howler._autoSuspend?.();
  if(active || kitSession) resetSleepTimer();
  if(!active) return;
  const at=performance.now();
  if(!engine){
    // Let the ordinary pads sound immediately during a cold model download.
    pending.push([name,time]);
    if(pending.length>96) pending.shift();
    face.listen();
    updateStatus();
  }else tap(name,time);
  face.react(name,at);
});

function enable(value,userInitiated=true){
  if(value===active || !audio) return;
  // Schedule before changing layout or starting an early model import.
  if(userInitiated){
    startKitAudio();
    power.play(value);
  }else power.quiet();
  active=value;
  stop();
  toggle.setAttribute('aria-checked',String(value));
  kit.classList.toggle('paired',value);
  // A first strike reveals U for this page. Switching only changes who plays it.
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
  if(!value){
    toggle.removeAttribute('aria-busy');
    return;
  }
  if(engine) return;
  toggle.setAttribute('aria-busy','true');
  load();
}

function pauseKit(){power.quiet();stop();releasePlayback();}
document.addEventListener('visibilitychange',()=>{if(document.hidden) pauseKit();});
window.addEventListener('pagehide',pauseKit);

// The switch is a single accessible target, including the portrait.
let drag, dragged=false;
toggle.addEventListener('pointerdown',e=>{
  if(!e.isPrimary || e.button!==0) return;
  // Give a cold device the whole press to wake up. Only a committed
  // click or drag makes sound. Retry on release for touch browsers.
  if(audio && audio.state!=='running') audio.resume();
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
