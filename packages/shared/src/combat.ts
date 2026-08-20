import { balance } from './balance.js';
import type { ChassisId, PersonalityId, WeaponId } from './types.js';

export function getWeapon(weaponId: WeaponId) {
  return balance.weapons[weaponId];
}

export function getHitboxRadius(chassisId: ChassisId): number {
  return balance.chassis[chassisId].hitboxRadiusPx;
}

export function distance(x1: number, y1: number, x2: number, y2: number): number {
  return Math.hypot(x2 - x1, y2 - y1);
}

export function getWeaponRange(weaponId: WeaponId): number {
  return getWeapon(weaponId).rangePx;
}

export function getWeaponDamage(weaponId: WeaponId): number {
  const weapon = getWeapon(weaponId);
  if ('damage' in weapon && typeof weapon.damage === 'number') {
    return weapon.damage;
  }
  if ('pelletDamage' in weapon && 'pelletCount' in weapon) {
    return weapon.pelletDamage * weapon.pelletCount;
  }
  return 6;
}

export function getFireIntervalSec(weaponId: WeaponId, overloaded: boolean): number {
  const weapon = getWeapon(weaponId);
  let rate = weapon.fireRatePerSec;
  if (overloaded) {
    rate *= 1 + balance.timings.overload.fireRateBonus;
  }
  return 1 / rate;
}

export function pickTargetId(
  personalityId: PersonalityId,
  selfId: string,
  units: Iterable<{ sessionId: string; x: number; y: number; hp: number; maxHp: number; alive: boolean }>,
): string | null {
  const enemies = [...units].filter((u) => u.alive && u.sessionId !== selfId);
  if (enemies.length === 0) return null;

  switch (personalityId) {
    case 'hunter': {
      const wounded = enemies.filter((u) => u.hp / u.maxHp <= 0.5);
      const pool = wounded.length > 0 ? wounded : enemies;
      pool.sort((a, b) => a.hp - b.hp);
      return pool[0]?.sessionId ?? null;
    }
    case 'sniper': {
      const self = [...units].find((u) => u.sessionId === selfId);
      if (!self) return enemies[0]?.sessionId ?? null;
      enemies.sort(
        (a, b) =>
          distance(self.x, self.y, b.x, b.y) - distance(self.x, self.y, a.x, a.y),
      );
      return enemies[0]?.sessionId ?? null;
    }
    case 'kamikaze': {
      enemies.sort((a, b) => b.hp - a.hp);
      return enemies[0]?.sessionId ?? null;
    }
    case 'berserk':
    case 'tank':
    case 'coward':
    default: {
      let nearest: (typeof enemies)[0] | null = null;
      let nearestDist = Infinity;
      const self = [...units].find((u) => u.sessionId === selfId);
      if (!self) return enemies[0]?.sessionId ?? null;
      for (const enemy of enemies) {
        const dist = distance(self.x, self.y, enemy.x, enemy.y);
        if (dist < nearestDist) {
          nearestDist = dist;
          nearest = enemy;
        }
      }
      return nearest?.sessionId ?? null;
    }
  }
}
