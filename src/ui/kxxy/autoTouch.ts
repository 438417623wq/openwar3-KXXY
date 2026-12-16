// KXXY 0.5.921 (62305762) AutoMouseGestureListener / GestureRecognizer (AGPL-3.0).
// Only the world and minimap need translation. Ordinary DOM HUD widgets retain their own
// click/drag handling; neither the original finger nor a second compatibility click reaches the map.
import { AutoPair, AUTO_SLOP, RtsGesture } from './rtsGesture';
import { ZOOM_RANGE, type ControlsState } from './state';
import { androidMatch } from '../androidMatch';

type Point = { x: number; y: number };
type MouseSink = (surface: HTMLElement, type: string, p: Point, button: number, buttons: number, prev: Point, id: number) => void;
const point = (e: PointerEvent): Point => ({x:e.clientX, y:e.clientY});
const gap = (a: Point, b: Point) => Math.hypot(a.x-b.x, a.y-b.y);
const surfaceAt = (el: EventTarget | null) => el instanceof Element ? el.closest<HTMLElement>('#map, .hud-minimap-view') : null;

export function installAutoTouch(state: () => ControlsState, live: () => boolean, mouse: MouseSink,
    feedback: () => void, shiftHeld: (down: boolean) => void, settled: () => void, anchor: HTMLElement) {
  const enabled = () => state().scheme === 'AutoLR' && live();
  const contacts = new Map<number, Point>();
  let first = -1, second = -1, surface: HTMLElement | null = null, previous: Point = {x:0,y:0};
  let gesture: RtsGesture | null = null, pair: AutoPair | null = null, startAt = 0, timer = 0;
  let mode: 'pending'|'box'|'aim'|'pan'|'miniDrag'|'miniHeld'|'two'|'remaining'|'spent' = 'spent';
  const isMini = () => surface?.classList.contains('hud-minimap-view');
  const emit = (type: string, p: Point, button: number, buttons: number) => {
    if (!surface) return;
    // The minimap's existing drag code captures a real, live contact. World pointer events,
    // like a gamepad's, are virtual and MapViewer never tries to capture their mouse id.
    mouse(surface, type, p, button, buttons, previous, isMini() ? first : 1); previous=p;
  };
  const click = (p: Point, button: 0 | 2) => { emit('pointermove',p,button,0); emit('pointerdown',p,button,button===2?2:1); emit('pointerup',p,button,0); };
  const disarm = () => { clearTimeout(timer); anchor.hidden=true; };
  const arm = (now: number) => {
    if (!enabled() || mode!=='pending' || !gesture?.arm(now)) return;
    feedback();
    if (isMini()) { mode='miniHeld'; click(contacts.get(first)!,2); }
    else if (!androidMatch?.targeting()) {
      anchor.style.left=gesture.origin.x+'px'; anchor.style.top=gesture.origin.y+'px'; anchor.hidden=false;
    }
  };
  const shift = document.createElement('button'); shift.className='kxxy-auto-shift'; shift.textContent='Shift';
  shift.type='button'; shift.hidden=true; document.body.append(shift); let shiftId=-1;
  const releaseShift = () => { if (shiftId>=0) { shiftId=-1; shiftHeld(false); shift.setAttribute('aria-pressed','false'); } };
  shift.onpointerdown=e=>{ if (!enabled() || shiftId>=0 || e.pointerType!=='touch') return; e.preventDefault(); shiftId=e.pointerId;
    shift.setPointerCapture(shiftId); shiftHeld(true); shift.setAttribute('aria-pressed','true'); };
  shift.onpointerup=shift.onpointercancel=shift.onlostpointercapture=e=>{ if(e.pointerId===shiftId)releaseShift(); };
  const cancel = () => {
    disarm(); releaseShift();
    if(mode==='box'||mode==='miniDrag')emit('pointercancel',previous,0,0);
    const target=surface, ids=[...contacts.keys()]; contacts.clear(); first=second=-1; surface=null; pair=null; gesture=null; mode='spent';
    if(target)for(const id of ids)if(target.hasPointerCapture(id))target.releasePointerCapture(id);
  };
  const pairFrame=()=>{const a=contacts.get(first)!, b=contacts.get(second)!; return {p:{x:(a.x+b.x)/2,y:(a.y+b.y)/2},distance:gap(a,b)};};
  const applyPair = () => {
    const {p,distance}=pairFrame(), {dx,dy,zoom}=pair!.sample(p,distance);
    const invert = state().invertScreenDrag ? -1 : 1;
    if(dx || dy)androidMatch?.pan(dx*state().panSpeed*invert,dy*state().panSpeed*invert);
    if(zoom!==1){const s=state();s.viewZoom=Math.max(ZOOM_RANGE[0],Math.min(ZOOM_RANGE[1],s.viewZoom*zoom));androidMatch?.zoom(s.viewZoom);}
    return p;
  };
  const consume=(e:PointerEvent)=>{e.preventDefault();e.stopImmediatePropagation();};
  const opts={capture:true,passive:false} as const;
  document.addEventListener('pointerdown',e=>{
    const hit=surfaceAt(e.target);
    if(e.pointerType!=='touch'||!enabled()||!hit)return;
    consume(e);const p=point(e);contacts.set(e.pointerId,p);
    if(contacts.size===1){
      surface=hit;first=e.pointerId;previous=p;startAt=e.timeStamp;mode='pending';
      gesture=new RtsGesture(p.x,p.y,startAt,state().boxHoldMs,AUTO_SLOP);
      if(!androidMatch?.placingBuilding())emit('pointermove',p,0,0);
      timer=window.setTimeout(()=>arm(performance.now()),Math.max(0,startAt+state().boxHoldMs-performance.now())+1);
    }else if(contacts.size===2 && mode!=='spent' && ((mode==='pending' && gesture?.mode!=='armed') ||
        (['pan','box','aim','miniDrag'].includes(mode) && e.timeStamp-startAt<=150))){
      disarm();if(mode==='box'||mode==='miniDrag')emit('pointercancel',previous,0,0);
      second=e.pointerId;const f=pairFrame();pair=new AutoPair(f.p,f.distance,e.timeStamp);mode='two';
    }
    surface?.setPointerCapture(e.pointerId);
  },opts);
  document.addEventListener('pointermove',e=>{
    if(e.pointerType!=='touch'||!contacts.has(e.pointerId))return;
    consume(e);if(!enabled()){cancel();return;}
    const p=point(e), prev=contacts.get(e.pointerId)!;contacts.set(e.pointerId,p);
    if(mode==='two'){if(e.pointerId===first||e.pointerId===second)applyPair();return;}
    if(e.pointerId!==first||!gesture)return;
    if(mode==='remaining'){const inv=state().invertScreenDrag?-1:1;androidMatch?.pan((p.x-prev.x)*state().panSpeed*inv,(p.y-prev.y)*state().panSpeed*inv);return;}
    if(mode==='pending' && gap(p,gesture.origin)>AUTO_SLOP){
      const intent=gesture.move(p.x,p.y,e.timeStamp);disarm();
      if(isMini())mode='miniDrag';else if(androidMatch?.targeting())mode='aim';else mode=intent==='box'?'box':'pan';
      previous=gesture.origin;
      if(mode==='box'||mode==='miniDrag')emit('pointerdown',previous,0,1);
    }
    if(mode==='box'||mode==='miniDrag')emit('pointermove',p,0,1);
    else if(mode==='aim')emit('pointermove',androidMatch?.placingBuilding()?{x:p.x,y:Math.max(0,p.y-56)}:p,0,0);
    else if(mode==='pan'){const inv=state().invertScreenDrag?-1:1;androidMatch?.pan((p.x-previous.x)*state().panSpeed*inv,(p.y-previous.y)*state().panSpeed*inv);previous=p;}
  },opts);
  const end=(e:PointerEvent)=>{
    if(e.pointerType!=='touch'||!contacts.has(e.pointerId))return;
    consume(e);if(e.type==='pointercancel'||!enabled()){cancel();return;}
    const p=point(e);contacts.set(e.pointerId,p);
    if(mode==='two' && (e.pointerId===first||e.pointerId===second)){
      const center=applyPair(), tap=pair!.tap(e.timeStamp);
      if(tap){
        // A right press on the world cancels a spell, build ghost or carried item through
        // the normal order path. Without one, the fallback is WORLD ONLY (never a HUD click).
        const at=surfaceAt(document.elementFromPoint(center.x,center.y));
        if(androidMatch?.targeting()||at?.id==='map'){
          const map=document.getElementById('map');if(map){const old=surface;surface=map;click(center,2);surface=old;}
        }
      }
      mode=!tap&&pair!.moved?'remaining':'spent';first=e.pointerId===first?second:first;second=-1;
    }else if(e.pointerId===first){
      if(mode==='pending' && gesture){
        // Recheck the contact timestamp: a busy render frame can deliver UP before the timer.
        if(isMini() && gesture.arm(e.timeStamp))arm(e.timeStamp);
        else click(p,isMini()||gesture.arm(e.timeStamp)||androidMatch?.targeting()?0:androidMatch?.autoButton(p.x,p.y)??0);
      }else if(mode==='box'||mode==='miniDrag')emit('pointerup',p,0,0);
      else if(mode==='aim' && !androidMatch?.placingBuilding())click(p,0);
      mode='spent';disarm();
    }
    contacts.delete(e.pointerId);if(surface?.hasPointerCapture(e.pointerId))surface.releasePointerCapture(e.pointerId);
    if(!contacts.size){disarm();surface=null;gesture=null;pair=null;first=second=-1;settled();}
  };
  document.addEventListener('pointerup',end,opts);document.addEventListener('pointercancel',end,opts);
  document.addEventListener('lostpointercapture',e=>{if(e.pointerType==='touch'&&contacts.has(e.pointerId))cancel();},true);
  return { cancel, update(){shift.hidden=!enabled();if(shift.hidden&&(contacts.size||shiftId>=0))cancel();} };
}
