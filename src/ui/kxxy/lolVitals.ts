// Ported from KXXY 0.5.921 (62305762) LolHeroVitals.java, RpgHealthBarPalette.java,
// and MeleeUIRpg's item quality / armor type display helpers. AGPL-3.0.

const HOLD_SEC = 0.15;
const FALL_SEC = 0.40;
export const HEAL_TIME_SEC = 0.82;

export function compactNumber(n: number): string {
  const v = Math.max(0, Math.round(n));
  if (v < 10_000) return String(v);
  const large = v >= 100_000_000;
  const divisor = large ? 100_000_000 : 10_000;
  const tenths = Math.floor(v / (divisor / 10));
  const whole = Math.floor(tenths / 10);
  const frac = tenths % 10;
  return `${whole}${frac === 0 ? '' : '.' + frac}${large ? '亿' : '万'}`;
}

export function formatCompactHp(value: number): string {
  const v = Math.max(0, Math.round(value));
  if (v >= 100_000) return (v / 10_000).toFixed(1) + '万';
  return String(v);
}

/** RpgHealthBarPalette.colorAt: interpolate low (0) -> mid (0.5) -> high (1.0) ARGB colors. */
export function paletteColorAt(low: number, mid: number, high: number, frac: number): string {
  const f = Math.max(0, Math.min(1, Number.isFinite(frac) ? frac : 0));
  const c0 = f < 0.5 ? low : mid;
  const c1 = f < 0.5 ? mid : high;
  const t = f < 0.5 ? f * 2 : (f - 0.5) * 2;
  const r = Math.round(((c0 >>> 16) & 255) + (((c1 >>> 16) & 255) - ((c0 >>> 16) & 255)) * t);
  const g = Math.round(((c0 >>> 8) & 255) + (((c1 >>> 8) & 255) - ((c0 >>> 8) & 255)) * t);
  const b = Math.round((c0 & 255) + ((c1 & 255) - (c0 & 255)) * t);
  return `rgb(${r},${g},${b})`;
}

/** MeleeUIRpg.parseItemQualityColor: extract WC3 |cAARRGGBB rarity tint (warm gold fallback). */
export function parseItemQualityColor(rawName?: string): string {
  if (rawName) {
    const m = rawName.match(/\|c[0-9a-f]{2}([0-9a-f]{2})([0-9a-f]{2})([0-9a-f]{2})/i);
    if (m) {
      const r = Math.max(64, parseInt(m[1], 16));
      const g = Math.max(64, parseInt(m[2], 16));
      const b = Math.max(64, parseInt(m[3], 16));
      return `rgb(${r},${g},${b})`;
    }
  }
  return 'rgb(235,199,112)';
}

/** MeleeUIRpg.defenseTypeShortLabel: WC3 ArmorType -> short Chinese label for target war card. */
export function defenseTypeLabel(type?: string): string {
  switch ((type ?? '').toLowerCase()) {
    case 'small': case 'light': return '轻甲';
    case 'medium': return '中甲';
    case 'large': case 'heavy': return '重甲';
    case 'fort': case 'fortified': return '城甲';
    case 'normal': return '普通';
    case 'hero': return '英雄';
    case 'divine': return '神圣';
    default: return '无甲';
  }
}

/** Port of LolHeroVitals.java: smooth gold damage trail, heal pulse & merged +HP popup. */
export class LolHeroVitals {
  heroId: number | null = null;
  hp = 0;
  trail = 0;
  mana = 0;
  healTime = 0;
  maximum = 0;
  maxMana = 0;
  hpText = '0 / 0';
  shortHp = '0/0';
  manaText = '0 / 0';
  shortMana = '0/0';
  percent = '0%';
  healText = '';
  private life = 0;
  private trailStart = 0;
  private trailTime = 0;
  private healing = 0;

  clear(): void {
    this.heroId = null;
    this.healTime = 0;
    this.trailTime = 0;
    this.trail = 0;
    this.hp = 0;
  }

  update(heroId: number | null, current: number, max: number, mp: number, mpMax: number, dtSec: number): void {
    if (heroId === null) { this.clear(); return; }
    const maxSafe = Math.max(1, Math.round(max));
    const next = Number.isFinite(current) ? Math.max(0, Math.min(current, maxSafe)) : 0;
    const frac = next / maxSafe;
    const reset = heroId !== this.heroId || maxSafe !== this.maximum || this.life <= 0 || next <= 0;
    const dt = Number.isFinite(dtSec) ? Math.max(0, Math.min(0.25, dtSec)) : 0;
    this.healTime = Math.max(0, this.healTime - dt);
    this.trailTime = Math.max(0, this.trailTime - dt);
    if (reset) {
      this.healTime = 0;
      this.trailTime = 0;
      this.trailStart = frac;
    } else if (next < this.life) {
      if (this.trailTime <= 0 || this.hp - frac >= 0.005) {
        this.trailStart = Math.max(this.trail, this.hp);
        this.trailTime = HOLD_SEC + FALL_SEC;
      }
      this.healTime = 0;
    } else if (next - this.life >= Math.max(1, maxSafe * 0.001)) {
      const gain = Math.round(next - this.life);
      this.healing = this.healTime > HEAL_TIME_SEC - 0.18 ? this.healing + gain : gain;
      this.healText = '+' + compactNumber(this.healing);
      this.healTime = HEAL_TIME_SEC;
      this.trailTime = 0;
    }
    const remaining = Math.min(1, this.trailTime / FALL_SEC);
    this.trail = frac + Math.max(0, this.trailStart - frac) * remaining * remaining;
    this.life = next;
    this.hp = frac;
    this.heroId = heroId;
    this.maximum = maxSafe;

    const mpMaxSafe = Math.max(0, Math.round(mpMax));
    const mpVal = Number.isFinite(mp) ? Math.max(0, Math.min(mp, mpMaxSafe)) : 0;
    this.maxMana = mpMaxSafe;
    this.mana = mpMaxSafe > 0 ? mpVal / mpMaxSafe : 0;

    const hpInt = Math.min(maxSafe, Math.max(0, Math.round(next)));
    const mpInt = Math.min(mpMaxSafe, Math.max(0, Math.round(mpVal)));
    this.hpText = `${hpInt} / ${maxSafe}`;
    this.shortHp = `${compactNumber(hpInt)}/${compactNumber(maxSafe)}`;
    this.manaText = `${mpInt} / ${mpMaxSafe}`;
    this.shortMana = `${compactNumber(mpInt)}/${compactNumber(mpMaxSafe)}`;
    const pct = frac > 0 ? Math.max(1, Math.floor(frac * 100)) : 0;
    this.percent = `${pct}%`;
  }

  critical(): boolean {
    return this.hp > 0 && this.hp < 0.25;
  }

  healFlash(): number {
    if (this.healTime <= 0.4) return 0;
    return Math.max(0, Math.min(1, (this.healTime - 0.4) / (HEAL_TIME_SEC - 0.4)));
  }
}

/** Smooth trailing HP ghost helper for the RPG/LOL Target Lock War Card. */
export class TargetHpTrail {
  private targetId: number | null = null;
  frac = 1;
  private hold = 0;

  update(id: number | null, hpFrac: number, dtSec: number): number {
    const f = Math.max(0, Math.min(1, Number.isFinite(hpFrac) ? hpFrac : 0));
    if (id !== this.targetId || f > this.frac) {
      this.targetId = id;
      this.frac = f;
      this.hold = 0;
      return this.frac;
    }
    if (this.frac - f > 0.004) {
      if (this.hold <= 0) this.hold = 0.14;
      this.hold = Math.max(0, this.hold - dtSec);
      if (this.hold <= 0) {
        this.frac = Math.max(f, this.frac - dtSec * 0.9);
      }
    } else {
      this.frac = f;
    }
    return this.frac;
  }
}
