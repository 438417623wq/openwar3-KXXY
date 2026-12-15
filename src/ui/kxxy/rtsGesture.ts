/** KXXY 0.5.921 RtsGestureListener (ported from 07a8f7c9, unchanged): fast drag pans, stationary hold arms selection.
 * The original contact is immutable: neither a jitter nor the arm timer moves it.
 */
export class RtsGesture {
  readonly origin: { x: number; y: number };
  mode: 'pending' | 'armed' | 'pan' | 'box' = 'pending';
  constructor(x: number, y: number, private began: number, private holdMs: number, private slop = 8) { this.origin = { x, y }; }
  arm(now: number): boolean {
    if (this.mode === 'pending' && now - this.began >= this.holdMs) this.mode = 'armed';
    return this.mode === 'armed';
  }
  move(x: number, y: number, now: number): 'pending' | 'armed' | 'pan' | 'box' {
    if (this.mode === 'pan' || this.mode === 'box') return this.mode;
    this.arm(now);
    if (Math.hypot(x - this.origin.x, y - this.origin.y) > this.slop) this.mode = this.mode === 'armed' ? 'box' : 'pan';
    return this.mode;
  }
}

/** KXXY 0.5.921, GestureRecognizer.twoFingerMoved/up and TouchSettings.defaults.
 * All distances here are CSS px (the donor's dp, not framebuffer pixels). */
export const AUTO_SLOP = 10;
export class AutoPair {
  moved = false;
  private zoomDistance = 0;
  private panLocked = false;
  private last: {x: number; y: number};
  constructor(private start: {x: number; y: number}, private span: number, private time: number) { this.last = start; }
  sample(p: {x: number; y: number}, distance: number): {dx:number; dy:number; zoom:number} {
    distance = Math.max(1, distance);
    const shift = Math.hypot(p.x-this.start.x,p.y-this.start.y), change = Math.abs(distance-this.span);
    this.moved ||= shift > AUTO_SLOP || change > AUTO_SLOP;
    if (!this.moved) return { dx:0, dy:0, zoom:1 };
    const dx=p.x-this.last.x, dy=p.y-this.last.y; this.last=p;
    let zoom=1;
    if (this.zoomDistance) {
      // Each 1.4× spread is a camera step of 1.08×. Crossing the initial 1.3× threshold does not jump.
      zoom=Math.pow(1.08,Math.log(distance/this.zoomDistance)/Math.log(1.4)); this.zoomDistance=distance;
    } else {
      this.panLocked ||= shift > 3*AUTO_SLOP && shift > change;
      const ratio=distance/Math.max(1,this.span);
      if (!this.panLocked && change>shift && (ratio>=1.3 || ratio<=1/1.3)) this.zoomDistance=distance;
    }
    return {dx,dy,zoom};
  }
  tap(now: number): boolean { return !this.moved && now-this.time <= 250; }
}
