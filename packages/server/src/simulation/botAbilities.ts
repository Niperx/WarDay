import { balance } from '@warday/shared';
import type { UnitState } from '@warday/shared';
import type { AiRuntime } from './aiController.js';

export interface BotAbilityRuntime {
  overloadEndsAt: number;
  overloadReadyAt: number;
}

export function isBot(sessionId: string): boolean {
  return sessionId.startsWith('bot-');
}

export function tickBotAbilities(
  sessionId: string,
  unit: UnitState,
  ai: AiRuntime,
  runtime: BotAbilityRuntime,
  target: UnitState | null,
  now: number,
): boolean {
  if (!isBot(sessionId) || !target) return false;

  const overloaded = now < runtime.overloadEndsAt;
  const overloadReady = now >= runtime.overloadReadyAt;
  const ultReady = now >= ai.ultReadyAt;
  const dist = Math.hypot(target.x - unit.x, target.y - unit.y);
  const targetHpRatio = target.hp / target.maxHp;
  const selfHpRatio = unit.hp / unit.maxHp;
  const personality = unit.personalityId;

  if (!overloaded && overloadReady) {
    let useOverload = false;

    if (unit.streak >= 2) useOverload = true;
    if (personality === 'berserk' && selfHpRatio < balance.ai.botAbilities.overloadHpThreshold) {
      useOverload = true;
    }
    if (personality === 'hunter' && targetHpRatio <= 0.5) useOverload = true;
    if (personality === 'sniper' && ai.phase === 'engage') useOverload = true;
    if (personality === 'coward' && ai.phase === 'burst') useOverload = true;
    if (personality === 'tank' && ai.phase === 'approach' && selfHpRatio > 0.6) {
      useOverload = true;
    }

    if (useOverload) {
      runtime.overloadEndsAt = now + balance.timings.overload.durationSec * 1000;
      runtime.overloadReadyAt = now + balance.timings.overload.cooldownSec * 1000;
      unit.overloaded = true;
      ai.moodLabel = 'ОГОНЬ';
    }
  }

  if (!ultReady || now < ai.ultActiveUntil) return false;

  if (personality === 'berserk' && dist <= balance.ai.botAbilities.berserkUltRangePx) {
    activateUlt(ai, 'ult_dash', balance.ults.berserk.dashDurationSec, now);
    ai.moodLabel = 'РЫВОК';
    return true;
  }

  if (personality === 'hunter' && targetHpRatio <= 0.42) {
    activateUlt(ai, 'ult_hunt', balance.ults.hunter.durationSec, now);
    ai.moodLabel = 'ДОБИВАНИЕ';
    return true;
  }

  if (personality === 'sniper' && ai.phase === 'engage' && dist > 160) {
    ai.sniperUltPending = true;
    ai.sniperUltFireAt = now + balance.ults.sniper.telegraphSec * 1000;
    ai.ultReadyAt = now + balance.timings.ult.cooldownSec * 1000;
    ai.moodLabel = 'ЗАРЯД';
    return true;
  }

  if (personality === 'tank' && selfHpRatio < 0.38) {
    ai.shieldRemaining = balance.ults.tank.absorbDamage;
    activateUlt(ai, 'ult_shield', balance.ults.tank.maxDurationSec, now);
    ai.moodLabel = 'ЩИТ';
    return true;
  }

  if (personality === 'coward' && (selfHpRatio < 0.32 || ai.phase === 'flee_crowd')) {
    activateUlt(ai, 'ult_panic', balance.ults.coward.durationSec, now);
    ai.moodLabel = 'ПАНИКА';
    return true;
  }

  if (
    personality === 'kamikaze' &&
    (dist <= balance.ai.botAbilities.kamikazeDetonateRangePx ||
      selfHpRatio <= balance.ai.botAbilities.kamikazeSelfHpThreshold)
  ) {
    activateUlt(ai, 'ult_charge', balance.ults.kamikaze.telegraphSec, now);
    ai.moodLabel = 'ДЕТОНАЦИЯ';
    return true;
  }

  return false;
}

function activateUlt(ai: AiRuntime, phase: AiRuntime['phase'], durationSec: number, now: number): void {
  ai.phase = phase;
  ai.phaseTimer = durationSec;
  ai.ultActiveUntil = now + durationSec * 1000;
  ai.ultReadyAt = now + balance.timings.ult.cooldownSec * 1000;
}

export function consumeSniperUlt(ai: AiRuntime, now: number): boolean {
  if (!ai.sniperUltPending || now < ai.sniperUltFireAt) return false;
  ai.sniperUltPending = false;
  return true;
}

export function absorbShieldDamage(ai: AiRuntime, damage: number): number {
  if (ai.shieldRemaining <= 0) return damage;
  const absorbed = Math.min(ai.shieldRemaining, damage);
  ai.shieldRemaining -= absorbed;
  if (ai.shieldRemaining <= 0) {
    ai.phase = 'approach';
    ai.moodLabel = '';
  }
  return damage - absorbed;
}
