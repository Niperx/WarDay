import { Graphics } from 'pixi.js';
import type { ChassisId, PersonalityId, WeaponId } from '@warday/shared';

export interface DrawUnitOptions {
  chassisId: ChassisId;
  weaponId: WeaponId;
  personalityId: PersonalityId;
  accent: number;
  radius: number;
  alpha: number;
  overloaded: boolean;
  streak: number;
}

const BODY = 0x141c2a;
const BODY_EDGE = 0x243048;

function personalityTint(personalityId: PersonalityId, accent: number): number {
  const tints: Partial<Record<PersonalityId, number>> = {
    berserk: 0xff3344,
    hunter: 0xc855ff,
    sniper: 0x66ccff,
    tank: 0x8899aa,
    coward: 0xffdd55,
    kamikaze: 0xff8833,
  };
  const tint = tints[personalityId];
  if (!tint) return accent;
  const ar = (accent >> 16) & 0xff;
  const ag = (accent >> 8) & 0xff;
  const ab = accent & 0xff;
  const tr = (tint >> 16) & 0xff;
  const tg = (tint >> 8) & 0xff;
  const tb = tint & 0xff;
  const r = Math.round(ar * 0.7 + tr * 0.3);
  const g = Math.round(ag * 0.7 + tg * 0.3);
  const b = Math.round(ab * 0.7 + tb * 0.3);
  return (r << 16) | (g << 8) | b;
}

function strokeOutline(g: Graphics, accent: number, width: number, alpha: number) {
  g.stroke({ color: accent, width, alpha, cap: 'round', join: 'round' });
}

function fillBody(g: Graphics, alpha: number) {
  g.fill({ color: BODY, alpha });
}

export function drawUnitShape(g: Graphics, opts: DrawUnitOptions) {
  const { chassisId, weaponId, personalityId, radius, alpha, overloaded, streak } = opts;
  const accent = personalityTint(personalityId, opts.accent);
  const glowAlpha = overloaded ? 0.35 : streak >= 3 ? 0.28 : 0.18;

  g.circle(0, 0, radius + 6);
  g.fill({ color: accent, alpha: glowAlpha * alpha });

  g.circle(0, 0, radius + 2);
  g.fill({ color: accent, alpha: 0.06 * alpha });

  if (chassisId === 'drone') {
    drawDrone(g, radius, accent, alpha);
  } else if (chassisId === 'tank') {
    drawTank(g, radius, accent, alpha);
  } else {
    drawMech(g, radius, accent, alpha);
  }

  drawWeapon(g, radius, weaponId, accent, alpha);

  if (overloaded) {
    g.circle(0, 0, radius + 8);
    g.stroke({ color: accent, width: 2, alpha: 0.55 * alpha });
  }
}

function drawDrone(g: Graphics, r: number, accent: number, alpha: number) {
  g.moveTo(r * 1.1, 0);
  g.lineTo(-r * 0.55, r * 0.62);
  g.lineTo(-r * 0.25, 0);
  g.lineTo(-r * 0.55, -r * 0.62);
  g.closePath();
  fillBody(g, alpha);
  strokeOutline(g, accent, 2, 0.95 * alpha);

  g.circle(-r * 0.45, r * 0.38, r * 0.14);
  g.fill({ color: accent, alpha: 0.75 * alpha });
  g.circle(-r * 0.45, -r * 0.38, r * 0.14);
  g.fill({ color: accent, alpha: 0.75 * alpha });

  g.moveTo(-r * 0.2, 0);
  g.lineTo(r * 0.5, 0);
  g.stroke({ color: accent, width: 1.5, alpha: 0.6 * alpha });
}

function drawMech(g: Graphics, r: number, accent: number, alpha: number) {
  g.roundRect(-r * 0.72, -r * 0.88, r * 1.44, r * 1.76, r * 0.18);
  fillBody(g, alpha);
  strokeOutline(g, accent, 2.5, 0.95 * alpha);

  g.roundRect(-r * 0.9, -r * 0.55, r * 0.38, r * 0.5, r * 0.1);
  g.fill({ color: BODY_EDGE, alpha: alpha });
  g.stroke({ color: accent, width: 1.5, alpha: 0.7 * alpha });
  g.roundRect(r * 0.52, -r * 0.55, r * 0.38, r * 0.5, r * 0.1);
  g.fill({ color: BODY_EDGE, alpha: alpha });
  g.stroke({ color: accent, width: 1.5, alpha: 0.7 * alpha });

  g.moveTo(0, -r * 0.35);
  g.lineTo(-r * 0.22, r * 0.15);
  g.lineTo(0, r * 0.05);
  g.lineTo(r * 0.22, r * 0.15);
  g.closePath();
  g.fill({ color: accent, alpha: 0.35 * alpha });
  g.stroke({ color: accent, width: 1, alpha: 0.8 * alpha });
}

function drawTank(g: Graphics, r: number, accent: number, alpha: number) {
  g.roundRect(-r * 1.05, -r * 0.42, r * 0.32, r * 0.84, r * 0.08);
  g.fill({ color: BODY_EDGE, alpha: alpha });
  g.stroke({ color: accent, width: 1.5, alpha: 0.65 * alpha });
  g.roundRect(r * 0.73, -r * 0.42, r * 0.32, r * 0.84, r * 0.08);
  g.fill({ color: BODY_EDGE, alpha: alpha });
  g.stroke({ color: accent, width: 1.5, alpha: 0.65 * alpha });

  g.roundRect(-r * 0.78, -r * 0.72, r * 1.56, r * 1.44, r * 0.14);
  fillBody(g, alpha);
  strokeOutline(g, accent, 3, 0.95 * alpha);

  g.roundRect(-r * 0.35, -r * 0.38, r * 0.7, r * 0.76, r * 0.1);
  g.fill({ color: BODY_EDGE, alpha: alpha });
  g.stroke({ color: accent, width: 2, alpha: 0.85 * alpha });

  g.rect(-r * 0.6, r * 0.08, r * 1.2, r * 0.1);
  g.fill({ color: accent, alpha: 0.4 * alpha });
}

function drawWeapon(
  g: Graphics,
  r: number,
  weaponId: WeaponId,
  accent: number,
  alpha: number,
) {
  const barrelColors: Record<WeaponId, number> = {
    machinegun: 0xd0eeff,
    laser: 0x66f0ff,
    rockets: 0xff6633,
    plasma: 0xcc66ff,
    shotgun: 0xffee88,
  };
  const barrelColor = barrelColors[weaponId] ?? accent;

  if (weaponId === 'laser') {
    g.rect(r * 0.35, -r * 0.06, r * 1.1, r * 0.12);
    g.fill({ color: barrelColor, alpha: 0.95 * alpha });
    g.stroke({ color: accent, width: 1, alpha: alpha });
    g.circle(r * 1.45, 0, r * 0.1);
    g.fill({ color: 0xffffff, alpha: alpha });
    return;
  }

  if (weaponId === 'rockets') {
    g.roundRect(r * 0.4, -r * 0.14, r * 0.55, r * 0.28, r * 0.06);
    g.fill({ color: barrelColor, alpha: 0.9 * alpha });
    g.stroke({ color: accent, width: 1.5, alpha: alpha });
    g.roundRect(r * 0.95, -r * 0.1, r * 0.45, r * 0.2, r * 0.05);
    g.fill({ color: 0xff4422, alpha: 0.85 * alpha });
    return;
  }

  if (weaponId === 'shotgun') {
    g.rect(r * 0.3, -r * 0.12, r * 0.75, r * 0.24);
    g.fill({ color: barrelColor, alpha: 0.9 * alpha });
    g.stroke({ color: accent, width: 1.5, alpha: alpha });
    g.moveTo(r * 1.05, -r * 0.2);
    g.lineTo(r * 1.25, 0);
    g.lineTo(r * 1.05, r * 0.2);
    g.closePath();
    g.fill({ color: accent, alpha: 0.5 * alpha });
    return;
  }

  g.rect(r * 0.25, -r * 0.08, r * 0.85, r * 0.16);
  g.fill({ color: barrelColor, alpha: 0.92 * alpha });
  g.stroke({ color: accent, width: 1.5, alpha: alpha });

  if (weaponId === 'plasma') {
    g.circle(r * 1.15, 0, r * 0.12);
    g.fill({ color: 0xee88ff, alpha: 0.85 * alpha });
  } else {
    g.circle(r * 1.05, 0, r * 0.07);
    g.fill({ color: 0xffffff, alpha: 0.7 * alpha });
  }
}

export function tracerColor(weaponId: WeaponId): number {
  const colors: Record<WeaponId, number> = {
    machinegun: 0xb8f8ff,
    laser: 0x44f0ff,
    rockets: 0xff6633,
    plasma: 0xdd66ff,
    shotgun: 0xffeeaa,
  };
  return colors[weaponId] ?? 0xb8f8ff;
}
