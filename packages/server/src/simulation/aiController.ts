import {
  balance,
  distance,
  getHitboxRadius,
  getWeaponRange,
  pickTargetId,
  type ChassisId,
  type PersonalityId,
  type WeaponId,
} from '@warday/shared';
import type { UnitState } from '@warday/shared';

export type AiPhase =
  | 'approach'
  | 'engage'
  | 'retreat'
  | 'burst'
  | 'turn_away'
  | 'cooldown'
  | 'kite'
  | 'flee_crowd';

export interface AiRuntime {
  targetSessionId: string | null;
  targetRefreshIn: number;
  phase: AiPhase;
  phaseTimer: number;
  burstShotsLeft: number;
  losBlockedFor: number;
}

export function createAiRuntime(): AiRuntime {
  return {
    targetSessionId: null,
    targetRefreshIn: 0,
    phase: 'approach',
    phaseTimer: 0,
    burstShotsLeft: 0,
    losBlockedFor: 0,
  };
}

interface UnitLike {
  sessionId: string;
  x: number;
  y: number;
  hp: number;
  maxHp: number;
  alive: boolean;
  personalityId: string;
  chassisId: string;
  weaponId: string;
}

export interface AiIntent {
  navGoalX: number;
  navGoalY: number;
  aimAngle: number;
  moveSpeedMul: number;
  canFire: boolean;
  facingThreshold: number;
}

export function refreshTargetIfNeeded(
  ai: AiRuntime,
  selfId: string,
  unit: UnitState,
  unitList: UnitLike[],
  dt: number,
): UnitLike | null {
  ai.targetRefreshIn -= dt;

  const currentTarget = ai.targetSessionId
    ? unitList.find((u) => u.sessionId === ai.targetSessionId && u.alive) ?? null
    : null;

  const shouldRefresh =
    ai.targetRefreshIn <= 0 ||
    !currentTarget ||
    ai.losBlockedFor >= balance.ai.losSwitchTargetSec;

  if (shouldRefresh) {
    ai.targetRefreshIn = balance.ai.targetRefreshSec;
    ai.losBlockedFor = 0;
    ai.targetSessionId = pickTargetId(
      unit.personalityId as PersonalityId,
      selfId,
      unitList,
    );
  }

  return ai.targetSessionId
    ? unitList.find((u) => u.sessionId === ai.targetSessionId && u.alive) ?? null
    : null;
}

function countNearbyEnemies(
  self: UnitLike,
  unitList: UnitLike[],
  radius: number,
): number {
  let count = 0;
  for (const other of unitList) {
    if (other.sessionId === self.sessionId || !other.alive) continue;
    if (distance(self.x, self.y, other.x, other.y) <= radius) {
      count += 1;
    }
  }
  return count;
}

export function updateAiPhase(
  ai: AiRuntime,
  unit: UnitState,
  target: UnitLike,
  unitList: UnitLike[],
  dt: number,
  hasLos: boolean,
): void {
  const personality = unit.personalityId as PersonalityId;
  const weaponRange = getWeaponRange(unit.weaponId as WeaponId);
  const dist = distance(unit.x, unit.y, target.x, target.y);
  const hitRadii =
    getHitboxRadius(unit.chassisId as ChassisId) +
    getHitboxRadius(target.chassisId as ChassisId);

  if (!hasLos) {
    ai.losBlockedFor += dt;
  } else {
    ai.losBlockedFor = 0;
  }

  ai.phaseTimer = Math.max(0, ai.phaseTimer - dt);

  if (personality === 'coward') {
    updateCowardPhase(ai, dist, weaponRange, hitRadii, unitList, unit, dt);
    return;
  }

  if (personality === 'tank') {
    const hpRatio = unit.hp / unit.maxHp;
    if (hpRatio < balance.ai.tankRetreatHpPercent) {
      ai.phase = 'retreat';
    } else if (hpRatio > balance.ai.tankReturnHpPercent && ai.phase === 'retreat') {
      ai.phase = 'approach';
    }
  }

  if (personality === 'sniper') {
    const tooClose = dist < weaponRange * 0.45;
    const optimal = dist >= weaponRange * 0.6 && dist <= weaponRange * 0.9;
    if (tooClose) {
      ai.phase = 'kite';
    } else if (optimal && hasLos) {
      ai.phase = 'engage';
    } else {
      ai.phase = 'approach';
    }
    return;
  }

  const inRange = dist <= weaponRange + hitRadii;
  if (inRange && hasLos) {
    ai.phase = 'engage';
  } else {
    ai.phase = 'approach';
  }
}

function updateCowardPhase(
  ai: AiRuntime,
  dist: number,
  weaponRange: number,
  hitRadii: number,
  unitList: UnitLike[],
  unit: UnitState,
  dt: number,
): void {
  const cfg = balance.ai.coward;
  const self = unitList.find((u) => u.sessionId === unit.sessionId);
  const crowdCount = self
    ? countNearbyEnemies(self, unitList, cfg.crowdAvoidRadiusPx)
    : 0;

  if (crowdCount >= cfg.crowdAvoidCount && ai.phase !== 'retreat' && ai.phase !== 'turn_away') {
    ai.phase = 'flee_crowd';
    ai.phaseTimer = 1.2;
    return;
  }

  if (ai.phase === 'cooldown') {
    if (ai.phaseTimer <= 0) {
      ai.phase = 'approach';
    }
    return;
  }

  if (ai.phase === 'turn_away') {
    if (ai.phaseTimer <= 0) {
      ai.phase = 'retreat';
      ai.phaseTimer = cfg.retreatDurationSec;
    }
    return;
  }

  if (ai.phase === 'retreat') {
    if (ai.phaseTimer <= 0) {
      ai.phase = 'cooldown';
      ai.phaseTimer = cfg.aggressionCooldownSec;
    }
    return;
  }

  if (ai.phase === 'flee_crowd') {
    if (ai.phaseTimer <= 0 && crowdCount < cfg.crowdAvoidCount) {
      ai.phase = 'approach';
    }
    return;
  }

  if (ai.phase === 'burst') {
    return;
  }

  const optimal = weaponRange * cfg.optimalRangePercent;
  if (dist <= optimal + hitRadii) {
    ai.phase = 'burst';
    ai.burstShotsLeft = cfg.burstShots;
  } else {
    ai.phase = 'approach';
  }
}

export function onCowardShotFired(ai: AiRuntime): void {
  if (ai.phase !== 'burst') return;
  ai.burstShotsLeft -= 1;
  if (ai.burstShotsLeft <= 0) {
    ai.phase = 'turn_away';
    ai.phaseTimer = 0.22;
  }
}

export function computeAiIntent(
  ai: AiRuntime,
  unit: UnitState,
  target: UnitLike | null,
  unitList: UnitLike[],
): AiIntent {
  const personality = unit.personalityId as PersonalityId;
  const weaponRange = getWeaponRange(unit.weaponId as WeaponId);
  const facingThreshold = balance.ai.fireFacingAngleRad;

  if (!target) {
    return {
      navGoalX: unit.x + Math.cos(unit.rotation) * 40,
      navGoalY: unit.y + Math.sin(unit.rotation) * 40,
      aimAngle: unit.rotation,
      moveSpeedMul: 0,
      canFire: false,
      facingThreshold,
    };
  }

  const dx = target.x - unit.x;
  const dy = target.y - unit.y;
  const dist = Math.hypot(dx, dy);
  const toward = Math.atan2(dy, dx);
  const away = Math.atan2(-dy, -dx);
  const fleeDist = 180;

  switch (ai.phase) {
    case 'retreat':
    case 'turn_away':
      return {
        navGoalX: unit.x + Math.cos(away) * fleeDist,
        navGoalY: unit.y + Math.sin(away) * fleeDist,
        aimAngle: away,
        moveSpeedMul: ai.phase === 'retreat' ? 1.05 : 0.35,
        canFire: false,
        facingThreshold,
      };

    case 'kite':
      return {
        navGoalX: unit.x + Math.cos(away) * fleeDist * 0.7,
        navGoalY: unit.y + Math.sin(away) * fleeDist * 0.7,
        aimAngle: toward,
        moveSpeedMul: 0.75,
        canFire: dist <= weaponRange * 1.05,
        facingThreshold,
      };

    case 'flee_crowd': {
      let cx = 0;
      let cy = 0;
      let n = 0;
      for (const other of unitList) {
        if (other.sessionId === unit.sessionId || !other.alive) continue;
        if (distance(unit.x, unit.y, other.x, other.y) <= balance.ai.coward.crowdAvoidRadiusPx) {
          cx += other.x;
          cy += other.y;
          n += 1;
        }
      }
      const fleeAngle =
        n > 0 ? Math.atan2(unit.y - cy / n, unit.x - cx / n) : away;
      return {
        navGoalX: unit.x + Math.cos(fleeAngle) * fleeDist,
        navGoalY: unit.y + Math.sin(fleeAngle) * fleeDist,
        aimAngle: fleeAngle,
        moveSpeedMul: 0.95,
        canFire: false,
        facingThreshold,
      };
    }

    case 'engage':
      return {
        navGoalX: target.x,
        navGoalY: target.y,
        aimAngle: toward,
        moveSpeedMul: personality === 'tank' ? 0.25 : 0.15,
        canFire: true,
        facingThreshold,
      };

    case 'burst':
      return {
        navGoalX: target.x,
        navGoalY: target.y,
        aimAngle: toward,
        moveSpeedMul: 0.12,
        canFire: true,
        facingThreshold,
      };

    case 'approach':
    default: {
      const stopDistance =
        personality === 'berserk' || personality === 'kamikaze'
          ? getHitboxRadius(target.chassisId as ChassisId) + 12
          : weaponRange * 0.72;

      if (dist <= stopDistance) {
        return {
          navGoalX: target.x,
          navGoalY: target.y,
          aimAngle: toward,
          moveSpeedMul: 0.1,
          canFire: true,
          facingThreshold,
        };
      }

      return {
        navGoalX: target.x,
        navGoalY: target.y,
        aimAngle: toward,
        moveSpeedMul: personality === 'kamikaze' ? 1 : 0.82,
        canFire: false,
        facingThreshold,
      };
    }
  }
}
