import { balance } from './balance.js';
import type { ChassisId, PersonalityId, WeaponId } from './types.js';

export function distance(x1: number, y1: number, x2: number, y2: number): number {
  return Math.hypot(x2 - x1, y2 - y1);
}
export interface TargetPickUnit {
  sessionId: string;
  x: number;
  y: number;
  hp: number;
  maxHp: number;
  alive: boolean;
  kills: number;
  streak: number;
}

export interface TargetPickContext {
  selfId: string;
  selfX: number;
  selfY: number;
  personalityId: PersonalityId;
  nemesisId: string | null;
  revengeUntil: number;
  currentTargetId: string | null;
  now: number;
}

export function scoreTarget(ctx: TargetPickContext, enemy: TargetPickUnit): number {
  const cfg = balance.ai.intrigue;
  const dist = distance(ctx.selfX, ctx.selfY, enemy.x, enemy.y);
  let score = 110 - dist * 0.07;

  const hpRatio = enemy.hp / enemy.maxHp;

  switch (ctx.personalityId) {
    case 'hunter':
      if (hpRatio <= 0.5) score += 45 + (1 - hpRatio) * 70;
      else score -= 18;
      break;
    case 'sniper':
      score += Math.min(dist, 500) * 0.06;
      if (dist < 180) score -= 35;
      break;
    case 'kamikaze':
      score += enemy.hp * 0.2 + enemy.kills * 12;
      break;
    case 'berserk':
      score += (320 - Math.min(dist, 320)) * 0.14;
      break;
    case 'coward':
      if (hpRatio <= 0.45) score += 30;
      if (dist > 380) score -= 25;
      break;
    case 'tank':
      score += (280 - Math.min(dist, 280)) * 0.07;
      break;
  }

  if (enemy.kills >= cfg.dogpileLeaderMinKills) {
    score += cfg.leaderKillFocusBonus + enemy.kills * 10;
  }

  if (enemy.streak >= 3) {
    score += 22 + enemy.streak * 4;
  }

  if (ctx.nemesisId === enemy.sessionId && ctx.now < ctx.revengeUntil) {
    score += cfg.revengeScoreBonus;
  }

  if (hpRatio <= 0.22) {
    score += 18;
  }

  if (ctx.currentTargetId === enemy.sessionId) {
    score += 12;
  }

  return score;
}

export function pickBestTargetId(
  ctx: TargetPickContext,
  units: Iterable<TargetPickUnit>,
): string | null {
  const enemies = [...units].filter((u) => u.alive && u.sessionId !== ctx.selfId);
  if (enemies.length === 0) return null;

  let bestId: string | null = null;
  let bestScore = -Infinity;

  for (const enemy of enemies) {
    const s = scoreTarget(ctx, enemy);
    if (s > bestScore) {
      bestScore = s;
      bestId = enemy.sessionId;
    }
  }

  return bestId;
}

/** @deprecated use pickBestTargetId with context */
export function pickTargetId(
  personalityId: PersonalityId,
  selfId: string,
  units: Iterable<{
    sessionId: string;
    x: number;
    y: number;
    hp: number;
    maxHp: number;
    alive: boolean;
    kills?: number;
    streak?: number;
  }>,
): string | null {
  const self = [...units].find((u) => u.sessionId === selfId);
  if (!self) return null;

  return pickBestTargetId(
    {
      selfId,
      selfX: self.x,
      selfY: self.y,
      personalityId,
      nemesisId: null,
      revengeUntil: 0,
      currentTargetId: null,
      now: Date.now(),
    },
    [...units].map((u) => ({
      sessionId: u.sessionId,
      x: u.x,
      y: u.y,
      hp: u.hp,
      maxHp: u.maxHp,
      alive: u.alive,
      kills: u.kills ?? 0,
      streak: u.streak ?? 0,
    })),
  );
}

export function getWeapon(weaponId: WeaponId) {
  return balance.weapons[weaponId];
}

export function getHitboxRadius(chassisId: ChassisId): number {
  return balance.chassis[chassisId].hitboxRadiusPx;
}

export function getWeaponRange(weaponId: WeaponId): number {
  return getWeapon(weaponId).rangePx;
}

export function getWeaponDamage(weaponId: WeaponId): number {  const weapon = getWeapon(weaponId);
  if ('damage' in weapon && typeof weapon.damage === 'number') {
    return weapon.damage;
  }
  if ('pelletDamage' in weapon && 'pelletCount' in weapon) {
    return weapon.pelletDamage * weapon.pelletCount;
  }
  return 6;
}

export function getFireIntervalSec(weaponId: WeaponId, overloaded: boolean): number {  const weapon = getWeapon(weaponId);
  let rate = weapon.fireRatePerSec;
  if (overloaded) {
    rate *= 1 + balance.timings.overload.fireRateBonus;
  }
  return 1 / rate;
}

export function computeAttackDamage(
  attacker: {
    personalityId: string;
    weaponId: WeaponId;
    overloaded: boolean;
    x: number;
    y: number;
  },
  target: { hp: number; maxHp: number; x: number; y: number },
  aiPhase: string,
  berserkUltActive: boolean,
  sniperUltPending: boolean,
): number {
  if (sniperUltPending) {
    const ult = balance.ults.sniper;
    return ult.damageMin + Math.random() * (ult.damageMax - ult.damageMin);
  }

  let damage = getWeaponDamage(attacker.weaponId);
  const dist = distance(attacker.x, attacker.y, target.x, target.y);
  const hpRatio = target.hp / target.maxHp;

  if (attacker.personalityId === 'hunter') {
    const ult = balance.ults.hunter;
    const huntActive = aiPhase === 'ult_hunt';
    if (hpRatio <= ult.woundedThresholdHpPercent || huntActive) {
      let bonus = ult.damageBonusVsWounded;
      if (attacker.overloaded) bonus += ult.damageBonusVsWoundedDuringOverload;
      if (huntActive) bonus += 0.15;
      damage *= 1 + bonus;
    }
  }

  if (attacker.personalityId === 'berserk' && berserkUltActive) {
    const ult = balance.ults.berserk;
    if (dist <= ult.nearRadiusPx) {
      damage *= 1 + ult.damageBonusNear;
    }
  }

  return Math.round(damage);
}
