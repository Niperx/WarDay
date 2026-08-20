import {
  balance,
  distance,
  findCoverPoint,
  findFlankGoal,
  getHitboxRadius,
  getWeaponRange,
  hasLineOfSight,
  pickBestTargetId,
  pickFlankSide,
  pickSearchWaypoint,
  scoreTarget,
  type TargetPickUnit,
  type ChassisId,
  type ObstacleRect,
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
  | 'flee_crowd'
  | 'seek_cover'
  | 'flank'
  | 'revenge'
  | 'ult_dash'
  | 'ult_hunt'
  | 'ult_panic'
  | 'ult_shield'
  | 'ult_charge'
  | 'search'
  | 'investigate';

export interface AiRuntime {
  targetSessionId: string | null;
  targetRefreshIn: number;
  targetLockUntil: number;
  phase: AiPhase;
  phaseTimer: number;
  burstShotsLeft: number;
  losBlockedFor: number;
  nemesisId: string | null;
  revengeUntil: number;
  lastDamageFromId: string | null;
  lastDamageAt: number;
  flankSide: 1 | -1;
  coverX: number;
  coverY: number;
  hasCoverPoint: boolean;
  ultActiveUntil: number;
  ultReadyAt: number;
  shieldRemaining: number;
  sniperUltPending: boolean;
  sniperUltFireAt: number;
  moodLabel: string;
  thinkPauseUntil: number;
  lastSeenX: number;
  lastSeenY: number;
  lastSeenAt: number;
  hasLastSeen: boolean;
  targetVisible: boolean;
  patrolX: number;
  patrolY: number;
  patrolReady: boolean;
  stuckSec: number;
  prevX: number;
  prevY: number;
}

export function createAiRuntime(): AiRuntime {
  const now = Date.now();
  return {
    targetSessionId: null,
    targetRefreshIn: 0,
    targetLockUntil: 0,
    phase: 'approach',
    phaseTimer: 0,
    burstShotsLeft: 0,
    losBlockedFor: 0,
    nemesisId: null,
    revengeUntil: 0,
    lastDamageFromId: null,
    lastDamageAt: 0,
    flankSide: 1,
    coverX: 0,
    coverY: 0,
    hasCoverPoint: false,
    ultActiveUntil: 0,
    ultReadyAt: now + balance.timings.ult.cooldownSec * 500,
    shieldRemaining: 0,
    sniperUltPending: false,
    sniperUltFireAt: 0,
    moodLabel: '',
    thinkPauseUntil: 0,
    lastSeenX: 0,
    lastSeenY: 0,
    lastSeenAt: 0,
    hasLastSeen: false,
    targetVisible: false,
    patrolX: 0,
    patrolY: 0,
    patrolReady: false,
    stuckSec: 0,
    prevX: 0,
    prevY: 0,
  };
}

export function initRevengeAi(ai: AiRuntime, killerId: string | null, now: number): void {
  if (!killerId) return;
  ai.nemesisId = killerId;
  ai.revengeUntil = now + balance.ai.intrigue.revengeDurationSec * 1000;
  ai.phase = 'search';
  ai.phaseTimer = 0;
  ai.targetSessionId = null;
  ai.hasLastSeen = false;
  ai.targetVisible = false;
  ai.moodLabel = 'МСТИТ';
}

interface UnitLike extends TargetPickUnit {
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

function toTargetUnits(units: UnitLike[]): TargetPickUnit[] {
  return units.map((u) => ({
    sessionId: u.sessionId,
    x: u.x,
    y: u.y,
    hp: u.hp,
    maxHp: u.maxHp,
    alive: u.alive,
    kills: u.kills,
    streak: u.streak,
  }));
}

function setMood(ai: AiRuntime, label: string): void {
  ai.moodLabel = label;
}

export function recordAiDamage(ai: AiRuntime, fromId: string, now: number, fromX?: number, fromY?: number): void {
  ai.lastDamageFromId = fromId;
  ai.lastDamageAt = now;
  if (fromX !== undefined && fromY !== undefined) {
    rememberSeen(ai, fromX, fromY, now);
    if (!ai.targetVisible) {
      ai.phase = 'investigate';
      setMood(ai, 'СЛЕД');
    }
  }
}

function rememberSeen(ai: AiRuntime, x: number, y: number, now: number): void {
  ai.lastSeenX = x;
  ai.lastSeenY = y;
  ai.lastSeenAt = now;
  ai.hasLastSeen = true;
}

function lastSeenExpired(ai: AiRuntime, now: number): boolean {
  if (!ai.hasLastSeen) return true;
  return now - ai.lastSeenAt > balance.ai.vision.lastSeenMemorySec * 1000;
}

function retargetPatrol(ai: AiRuntime, unit: UnitState, obstacles: ObstacleRect[]): void {
  const arena = balance.meta.arena;
  const radius = getHitboxRadius(unit.chassisId as ChassisId);
  const point = pickSearchWaypoint(
    unit.x,
    unit.y,
    radius,
    obstacles,
    arena.widthPx,
    arena.heightPx,
    ai.patrolReady ? ai.patrolX : undefined,
    ai.patrolReady ? ai.patrolY : undefined,
  );
  ai.patrolX = point.x;
  ai.patrolY = point.y;
  ai.patrolReady = true;
}

function ensurePatrol(ai: AiRuntime, unit: UnitState, obstacles: ObstacleRect[]): void {
  if (!ai.patrolReady) {
    retargetPatrol(ai, unit, obstacles);
    return;
  }
  if (distance(unit.x, unit.y, ai.patrolX, ai.patrolY) < 55) {
    retargetPatrol(ai, unit, obstacles);
  }
}

export function noticeMovement(ai: AiRuntime, unit: UnitState, dt: number, obstacles: ObstacleRect[]): void {
  const moved = distance(unit.x, unit.y, ai.prevX, ai.prevY);
  if (ai.prevX === 0 && ai.prevY === 0) {
    ai.prevX = unit.x;
    ai.prevY = unit.y;
    return;
  }

  if (moved < 8) {
    ai.stuckSec += dt;
  } else {
    ai.stuckSec = 0;
  }
  ai.prevX = unit.x;
  ai.prevY = unit.y;

  if (ai.stuckSec < 0.55) return;

  ai.stuckSec = 0;
  ai.hasLastSeen = false;
  ai.phase = 'search';
  retargetPatrol(ai, unit, obstacles);
  setMood(ai, 'ПОИСК');
}

function visibleEnemies(
  self: UnitState,
  unitList: UnitLike[],
  obstacles: ObstacleRect[],
): UnitLike[] {
  return unitList.filter(
    (u) =>
      u.alive &&
      u.sessionId !== self.sessionId &&
      hasLineOfSight(self.x, self.y, u.x, u.y, obstacles),
  );
}

export function refreshTargetIfNeeded(
  ai: AiRuntime,
  selfId: string,
  unit: UnitState,
  unitList: UnitLike[],
  dt: number,
  now: number,
  obstacles: ObstacleRect[],
): UnitLike | null {
  ai.targetRefreshIn -= dt;

  const seen = visibleEnemies(unit, unitList, obstacles);
  const currentTarget = ai.targetSessionId
    ? unitList.find((u) => u.sessionId === ai.targetSessionId && u.alive) ?? null
    : null;
  const currentVisible = currentTarget
    ? seen.some((u) => u.sessionId === currentTarget.sessionId)
    : false;

  ai.targetVisible = currentVisible;

  if (currentVisible && currentTarget) {
    rememberSeen(ai, currentTarget.x, currentTarget.y, now);
    ai.losBlockedFor = 0;
  } else {
    ai.losBlockedFor += dt;
  }

  if (lastSeenExpired(ai, now)) {
    ai.hasLastSeen = false;
  }

  const ctx = {
    selfId,
    selfX: unit.x,
    selfY: unit.y,
    personalityId: unit.personalityId as PersonalityId,
    nemesisId: ai.nemesisId,
    revengeUntil: ai.revengeUntil,
    currentTargetId: currentVisible ? ai.targetSessionId : null,
    now,
  };

  const shouldRefresh =
    ai.targetRefreshIn <= 0 ||
    !currentTarget ||
    (!currentVisible && ai.losBlockedFor >= balance.ai.losSwitchTargetSec);

  if (shouldRefresh) {
    ai.targetRefreshIn = balance.ai.targetRefreshSec;
    let nextId = pickBestTargetId(ctx, toTargetUnits(seen));

    if (currentVisible && currentTarget && now < ai.targetLockUntil && nextId) {
      const challenger = seen.find((u) => u.sessionId === nextId) ?? null;
      if (challenger) {
        const currentScore = scoreTarget(ctx, currentTarget);
        const challengerScore = scoreTarget(ctx, challenger);
        if (challengerScore - currentScore < balance.ai.intrigue.targetSwitchScoreDelta) {
          nextId = currentTarget.sessionId;
        }
      }
    }

    if (nextId && nextId !== ai.targetSessionId) {
      ai.targetSessionId = nextId;
      ai.targetLockUntil = now + balance.ai.intrigue.targetStickinessSec * 1000;
      ai.losBlockedFor = 0;
      scheduleThinkPause(ai, now);
    } else if (!ai.targetSessionId && nextId) {
      ai.targetSessionId = nextId;
      ai.targetLockUntil = now + balance.ai.intrigue.targetStickinessSec * 1000;
    } else if (!currentVisible && !nextId && ai.losBlockedFor >= balance.ai.losSwitchTargetSec) {
      ai.targetSessionId = null;
    }
  }

  if (unit.personalityId === 'hunter' && currentVisible && currentTarget) {
    const wounded = seen.filter((u) => u.hp / u.maxHp <= 0.5);
    if (wounded.length > 0) {
      wounded.sort((a, b) => a.hp - b.hp);
      const bestWounded = wounded[0];
      if (
        bestWounded &&
        bestWounded.sessionId !== ai.targetSessionId &&
        bestWounded.hp < currentTarget.hp * 0.85
      ) {
        ai.targetSessionId = bestWounded.sessionId;
        ai.targetLockUntil = now + 1.2 * 1000;
        setMood(ai, 'ДОБИВАЕТ');
      }
    }
  }

  if (!ai.targetVisible) {
    if (ai.hasLastSeen) {
      const arrived =
        distance(unit.x, unit.y, ai.lastSeenX, ai.lastSeenY) <=
        balance.ai.vision.arriveLastSeenPx;
      if (arrived) {
        ai.hasLastSeen = false;
        ai.phase = 'search';
        setMood(ai, 'ПОИСК');
      } else if (ai.phase !== 'search') {
        ai.phase = 'investigate';
        setMood(ai, now < ai.revengeUntil ? 'МСТИТ' : 'СЛЕД');
      }
    } else {
      ai.phase = 'search';
      ensurePatrol(ai, unit, obstacles);
      if (now < ai.revengeUntil) setMood(ai, 'МСТИТ');
      else setMood(ai, 'ПОИСК');
    }
  }

  return ai.targetSessionId
    ? unitList.find((u) => u.sessionId === ai.targetSessionId && u.alive) ?? null
    : null;
}

function scheduleThinkPause(ai: AiRuntime, now: number): void {
  const cfg = balance.ai.intrigue;
  const pause =
    cfg.thinkPauseMinSec +
    Math.random() * (cfg.thinkPauseMaxSec - cfg.thinkPauseMinSec);
  ai.thinkPauseUntil = now + pause * 1000;
}

function countNearbyEnemies(self: UnitLike, unitList: UnitLike[], radius: number): number {
  let count = 0;
  for (const other of unitList) {
    if (other.sessionId === self.sessionId || !other.alive) continue;
    if (distance(self.x, self.y, other.x, other.y) <= radius) {
      count += 1;
    }
  }
  return count;
}

function isUltActive(ai: AiRuntime, now: number): boolean {
  return now < ai.ultActiveUntil;
}

export function updateAiPhase(
  ai: AiRuntime,
  unit: UnitState,
  target: UnitLike,
  unitList: UnitLike[],
  dt: number,
  hasLos: boolean,
  now: number,
  obstacles: ObstacleRect[],
): void {
  const personality = unit.personalityId as PersonalityId;
  const weaponRange = getWeaponRange(unit.weaponId as WeaponId);
  const dist = distance(unit.x, unit.y, target.x, target.y);
  const hitRadii =
    getHitboxRadius(unit.chassisId as ChassisId) +
    getHitboxRadius(target.chassisId as ChassisId);
  const hpRatio = unit.hp / unit.maxHp;

  ai.phaseTimer = Math.max(0, ai.phaseTimer - dt);

  if (isUltActive(ai, now)) {
    if (ai.phase === 'ult_dash' || ai.phase === 'ult_hunt' || ai.phase === 'ult_panic') {
      return;
    }
  }

  if (!hasLos) {
    if (ai.hasLastSeen) {
      ai.phase = 'investigate';
      setMood(ai, now < ai.revengeUntil ? 'МСТИТ' : 'СЛЕД');
    } else {
      ai.phase = 'search';
      setMood(ai, now < ai.revengeUntil ? 'МСТИТ' : 'ПОИСК');
    }
    return;
  }

  if (ai.phase === 'revenge' && now >= ai.revengeUntil) {
    ai.phase = 'approach';
    ai.moodLabel = '';
  }

  if (target.kills >= balance.ai.intrigue.dogpileLeaderMinKills && ai.phase === 'approach') {
    setMood(ai, 'ЛИДЕР');
  }

  if (personality === 'coward') {
    updateCowardPhase(ai, dist, weaponRange, hitRadii, unitList, unit, dt);
    return;
  }

  if (personality === 'kamikaze') {
    updateKamikazePhase(ai, dist, hitRadii, hpRatio);
    return;
  }

  if (personality === 'tank') {
    updateTankPhase(ai, unit, target, hpRatio, hasLos, dist, weaponRange, obstacles);
    return;
  }

  if (personality === 'sniper') {
    updateSniperPhase(ai, dist, weaponRange, hasLos);
    return;
  }

  if (personality === 'hunter' && target.hp / target.maxHp <= 0.5) {
    setMood(ai, 'ОХОТА');
  }

  if (personality === 'berserk') {
    setMood(ai, hpRatio < 0.4 ? 'ЯРОСТЬ' : 'ШТУРМ');
  }

  const inRange = dist <= weaponRange + hitRadii;
  if (inRange && hasLos) {
    ai.phase = 'engage';
  } else {
    ai.phase = ai.phase === 'flank' && hasLos ? 'approach' : ai.phase === 'flank' ? 'flank' : 'approach';
  }
}

function updateTankPhase(
  ai: AiRuntime,
  unit: UnitState,
  target: UnitLike,
  hpRatio: number,
  hasLos: boolean,
  dist: number,
  weaponRange: number,
  obstacles: ObstacleRect[],
): void {
  const radius = getHitboxRadius(unit.chassisId as ChassisId);

  if (hpRatio < balance.ai.tankRetreatHpPercent) {
    const threatId = ai.lastDamageFromId ?? target.sessionId;
    const threat = { x: target.x, y: target.y };
    const cover = findCoverPoint(unit.x, unit.y, threat.x, threat.y, radius, obstacles);
    if (cover) {
      ai.hasCoverPoint = true;
      ai.coverX = cover.x;
      ai.coverY = cover.y;
      ai.phase = 'seek_cover';
      setMood(ai, 'УКРЫТИЕ');
    } else {
      ai.phase = 'retreat';
      setMood(ai, 'ОТСТУП');
    }
    return;
  }

  if (hpRatio > balance.ai.tankReturnHpPercent && (ai.phase === 'retreat' || ai.phase === 'seek_cover')) {
    ai.phase = 'approach';
    ai.hasCoverPoint = false;
    setMood(ai, 'В БОЙ');
  }

  if (ai.phase === 'seek_cover' && ai.hasCoverPoint) {
    if (distance(unit.x, unit.y, ai.coverX, ai.coverY) < 28 && hasLos) {
      ai.phase = 'engage';
    }
    return;
  }

  const inRange = dist <= weaponRange + radius + getHitboxRadius(target.chassisId as ChassisId);
  ai.phase = inRange && hasLos ? 'engage' : 'approach';
}

function updateSniperPhase(
  ai: AiRuntime,
  dist: number,
  weaponRange: number,
  hasLos: boolean,
): void {
  const tooClose = dist < weaponRange * 0.42;
  const optimal = dist >= weaponRange * 0.58 && dist <= weaponRange * 0.92;
  if (tooClose) {
    ai.phase = 'kite';
    setMood(ai, 'ОТСТУП');
  } else if (optimal && hasLos) {
    ai.phase = 'engage';
    setMood(ai, 'ВЫСТРЕЛ');
  } else {
    ai.phase = 'approach';
    setMood(ai, 'ПОЗИЦИЯ');
  }
}

function updateKamikazePhase(ai: AiRuntime, dist: number, hitRadii: number, hpRatio: number): void {
  if (ai.phase === 'ult_charge') return;
  ai.phase = dist <= hitRadii + 40 ? 'engage' : 'approach';
  setMood(ai, hpRatio < balance.ai.botAbilities.kamikazeSelfHpThreshold ? 'РЫВОК' : 'ЦЕЛЬ');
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
  void dt;
  const cfg = balance.ai.coward;
  const self = unitList.find((u) => u.sessionId === unit.sessionId);
  const crowdCount = self
    ? countNearbyEnemies(self, unitList, cfg.crowdAvoidRadiusPx)
    : 0;

  if (crowdCount >= cfg.crowdAvoidCount && ai.phase !== 'retreat' && ai.phase !== 'turn_away') {
    ai.phase = 'flee_crowd';
    ai.phaseTimer = 1.4;
    setMood(ai, 'ПАНИКА');
    return;
  }

  if (ai.phase === 'cooldown') {
    if (ai.phaseTimer <= 0) ai.phase = 'approach';
    return;
  }

  if (ai.phase === 'turn_away') {
    if (ai.phaseTimer <= 0) {
      ai.phase = 'retreat';
      ai.phaseTimer = cfg.retreatDurationSec;
      setMood(ai, 'ОТСТУП');
    }
    return;
  }

  if (ai.phase === 'retreat') {
    if (ai.phaseTimer <= 0) {
      ai.phase = 'cooldown';
      ai.phaseTimer = cfg.aggressionCooldownSec;
      setMood(ai, 'ПАУЗА');
    }
    return;
  }

  if (ai.phase === 'flee_crowd') {
    if (ai.phaseTimer <= 0 && crowdCount < cfg.crowdAvoidCount) {
      ai.phase = 'approach';
    }
    return;
  }

  if (ai.phase === 'burst') return;

  const optimal = weaponRange * cfg.optimalRangePercent;
  if (dist <= optimal + hitRadii) {
    ai.phase = 'burst';
    ai.burstShotsLeft = cfg.burstShots;
    setMood(ai, 'ЗАЛП');
  } else {
    ai.phase = 'approach';
    setMood(ai, 'ПОДКРАД');
  }
}

export function onCowardShotFired(ai: AiRuntime): void {
  if (ai.phase !== 'burst') return;
  ai.burstShotsLeft -= 1;
  if (ai.burstShotsLeft <= 0) {
    ai.phase = 'turn_away';
    ai.phaseTimer = 0.22;
    setMood(ai, 'РАЗВОРОТ');
  }
}

export function computeAiIntent(
  ai: AiRuntime,
  unit: UnitState,
  target: UnitLike | null,
  unitList: UnitLike[],
  now: number,
  obstacles: ObstacleRect[],
): AiIntent {
  const personality = unit.personalityId as PersonalityId;
  const weaponRange = getWeaponRange(unit.weaponId as WeaponId);
  const facingThreshold = balance.ai.fireFacingAngleRad;

  if (now < ai.thinkPauseUntil && ai.targetVisible) {
    return {
      navGoalX: unit.x,
      navGoalY: unit.y,
      aimAngle: unit.rotation,
      moveSpeedMul: 0,
      canFire: false,
      facingThreshold,
    };
  }

  if (ai.phase === 'search' || (!ai.targetVisible && !ai.hasLastSeen) || !target) {
    ensurePatrol(ai, unit, obstacles);
    const patrolAngle = Math.atan2(ai.patrolY - unit.y, ai.patrolX - unit.x);
    return {
      navGoalX: ai.patrolX,
      navGoalY: ai.patrolY,
      aimAngle: patrolAngle,
      moveSpeedMul: balance.ai.vision.searchSpeedMul,
      canFire: false,
      facingThreshold,
    };
  }

  if (ai.phase === 'investigate' || !ai.targetVisible) {
    const seenAngle = Math.atan2(ai.lastSeenY - unit.y, ai.lastSeenX - unit.x);
    return {
      navGoalX: ai.lastSeenX,
      navGoalY: ai.lastSeenY,
      aimAngle: seenAngle,
      moveSpeedMul: balance.ai.vision.investigateSpeedMul,
      canFire: false,
      facingThreshold,
    };
  }

  const dx = target.x - unit.x;
  const dy = target.y - unit.y;
  const dist = Math.hypot(dx, dy);
  const toward = Math.atan2(dy, dx);
  const away = Math.atan2(-dy, -dx);
  const fleeDist = 200;

  if (ai.phase === 'ult_dash') {
    return {
      navGoalX: target.x,
      navGoalY: target.y,
      aimAngle: toward,
      moveSpeedMul: 1.35,
      canFire: true,
      facingThreshold: facingThreshold * 1.6,
    };
  }

  if (ai.phase === 'ult_hunt') {
    return {
      navGoalX: target.x,
      navGoalY: target.y,
      aimAngle: toward,
      moveSpeedMul: 0.55,
      canFire: true,
      facingThreshold,
    };
  }

  if (ai.phase === 'ult_panic') {
    return {
      navGoalX: unit.x + Math.cos(away) * fleeDist * 1.2,
      navGoalY: unit.y + Math.sin(away) * fleeDist * 1.2,
      aimAngle: away,
      moveSpeedMul: 1.25,
      canFire: false,
      facingThreshold,
    };
  }

  if (ai.phase === 'ult_charge') {
    return {
      navGoalX: target.x,
      navGoalY: target.y,
      aimAngle: toward,
      moveSpeedMul: 0.35,
      canFire: false,
      facingThreshold,
    };
  }

  if (ai.phase === 'seek_cover' && ai.hasCoverPoint) {
    return {
      navGoalX: ai.coverX,
      navGoalY: ai.coverY,
      aimAngle: toward,
      moveSpeedMul: 0.9,
      canFire: dist <= weaponRange * 1.05,
      facingThreshold,
    };
  }

  if (ai.phase === 'flank') {
    const flank = findFlankGoal(unit.x, unit.y, target.x, target.y, ai.flankSide);
    return {
      navGoalX: flank.x,
      navGoalY: flank.y,
      aimAngle: toward,
      moveSpeedMul: 0.78,
      canFire: false,
      facingThreshold,
    };
  }

  if (ai.phase === 'revenge') {
    return {
      navGoalX: target.x,
      navGoalY: target.y,
      aimAngle: toward,
      moveSpeedMul: 0.92,
      canFire: dist <= weaponRange * 1.05,
      facingThreshold,
    };
  }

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
        navGoalX: unit.x + Math.cos(away) * fleeDist * 0.75,
        navGoalY: unit.y + Math.sin(away) * fleeDist * 0.75,
        aimAngle: toward,
        moveSpeedMul: 0.78,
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
      const fleeAngle = n > 0 ? Math.atan2(unit.y - cy / n, unit.x - cx / n) : away;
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
        moveSpeedMul: personality === 'tank' ? 0.22 : personality === 'sniper' ? 0.08 : 0.14,
        canFire: true,
        facingThreshold,
      };

    case 'burst':
      return {
        navGoalX: target.x,
        navGoalY: target.y,
        aimAngle: toward,
        moveSpeedMul: 0.1,
        canFire: true,
        facingThreshold,
      };

    case 'approach':
    default: {
      const stopDistance =
        personality === 'berserk' || personality === 'kamikaze'
          ? getHitboxRadius(target.chassisId as ChassisId) + 14
          : weaponRange * 0.72;

      if (dist <= stopDistance) {
        return {
          navGoalX: target.x,
          navGoalY: target.y,
          aimAngle: toward,
          moveSpeedMul: 0.12,
          canFire: true,
          facingThreshold,
        };
      }

      return {
        navGoalX: target.x,
        navGoalY: target.y,
        aimAngle: toward,
        moveSpeedMul:
          personality === 'kamikaze' ? 1.05 : personality === 'berserk' ? 0.88 : 0.8,
        canFire: false,
        facingThreshold,
      };
    }
  }
}

export function isBerserkUltActive(ai: AiRuntime, now: number): boolean {
  return ai.phase === 'ult_dash' && now < ai.ultActiveUntil;
}
