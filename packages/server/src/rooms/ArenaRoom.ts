import { Room, Client } from 'colyseus';
import {
  ArenaState,
  UnitState,
  angleDiff,
  balance,
  distance,
  computeAttackDamage,
  getChassis,
  getDefaultObstacles,
  getFireIntervalSec,
  getHitboxRadius,
  getMoveSpeedPxPerSec,
  getWeaponRange,
  hasLineOfSight,
  isNavigablePoint,
  pickClearSpawn,
  type ChassisId,
  type JoinOptions,
  type ObstacleRect,
  type PersonalityId,
  type PlayerBuild,
  type ServerMessage,
  type WeaponId,
  TICK_RATE_HZ,
} from '@warday/shared';
import {
  computeAiIntent,
  createAiRuntime,
  initRevengeAi,
  isBerserkUltActive,
  noticeMovement,
  onCowardShotFired,
  recordAiDamage,
  refreshTargetIfNeeded,
  updateAiPhase,
  type AiRuntime,
} from '../simulation/aiController.js';
import {
  absorbShieldDamage,
  consumeSniperUlt,
  tickBotAbilities,
} from '../simulation/botAbilities.js';
import { applySteeredMovement } from '../simulation/movement.js';
import { BOT_COUNT, botSessionId, createBotBuild } from '../simulation/bots.js';

interface UnitRuntime {
  ai: AiRuntime;
  fireCooldown: number;
  overloadEndsAt: number;
  overloadReadyAt: number;
  invulnerableUntil: number;
  lastKillerId: string | null;
}

export class ArenaRoom extends Room<{ state: ArenaState }> {
  state = new ArenaState();
  private runtimes = new Map<string, UnitRuntime>();
  private phoneSessions = new Set<string>();
  private obstacles: ObstacleRect[] = [];

  onCreate() {
    this.state.arenaWidth = balance.meta.arena.widthPx;
    this.state.arenaHeight = balance.meta.arena.heightPx;
    this.obstacles = getDefaultObstacles(this.state.arenaWidth, this.state.arenaHeight);

    this.onMessage('overload', (client) => this.handleOverload(client.sessionId));
    this.onMessage('ult', (client) => this.handleUlt(client.sessionId));

    for (let i = 0; i < BOT_COUNT; i++) {
      this.spawnUnit(botSessionId(i), createBotBuild(i));
    }

    this.setSimulationInterval((deltaTime) => this.tick(deltaTime), 1000 / TICK_RATE_HZ);
  }

  onJoin(client: Client, options: JoinOptions) {
    if (options.role === 'arena') {
      return;
    }

    if (options.role === 'phone' && options.build) {
      this.phoneSessions.add(client.sessionId);
      this.spawnUnit(client.sessionId, options.build);
      this.refreshCounts();
    }
  }

  onLeave(client: Client) {
    this.phoneSessions.delete(client.sessionId);
    this.state.units.delete(client.sessionId);
    this.runtimes.delete(client.sessionId);
    this.refreshCounts();
  }

  private spawnUnit(sessionId: string, build: PlayerBuild) {
    const chassis = getChassis(build.chassisId);
    const spawn = pickClearSpawn(
      this.state.arenaWidth,
      this.state.arenaHeight,
      chassis.hitboxRadiusPx,
      this.obstacles,
    );

    const unit = new UnitState();
    unit.sessionId = sessionId;
    unit.name = build.name.slice(0, 16);
    unit.chassisId = build.chassisId;
    unit.weaponId = build.weaponId;
    unit.personalityId = build.personalityId;
    unit.color = build.color;
    unit.x = spawn.x;
    unit.y = spawn.y;
    unit.rotation = Math.random() * Math.PI * 2;
    unit.hp = chassis.hp;
    unit.maxHp = chassis.hp;
    unit.alive = true;
    unit.respawnInSec = 0;
    unit.streak = 0;
    unit.lastFireAt = 0;
    unit.aiMood = '';

    this.state.units.set(sessionId, unit);
    this.runtimes.set(sessionId, {
      ai: createAiRuntime(),
      fireCooldown: 0,
      overloadEndsAt: 0,
      overloadReadyAt: 0,
      invulnerableUntil: Date.now() + balance.timings.invulnerabilityAfterRespawnSec * 1000,
      lastKillerId: null,
    });
  }

  private tick(deltaTimeMs: number) {
    const dt = deltaTimeMs / 1000;
    const now = Date.now();
    const unitList = [...this.state.units.values()];

    for (const [sessionId, unit] of this.state.units.entries()) {
      const runtime = this.runtimes.get(sessionId);
      if (!runtime) continue;

      if (!unit.alive) {
        unit.respawnInSec = Math.max(0, unit.respawnInSec - dt);
        if (unit.respawnInSec <= 0) {
          this.respawnUnit(sessionId, unit);
        }
        continue;
      }

      unit.overloaded = now < runtime.overloadEndsAt;
      runtime.fireCooldown = Math.max(0, runtime.fireCooldown - dt);

      const targetUnit = refreshTargetIfNeeded(
        runtime.ai,
        sessionId,
        unit,
        unitList,
        dt,
        now,
        this.obstacles,
      );

      const target = targetUnit ? this.state.units.get(targetUnit.sessionId) : null;
      const los = !!(
        target?.alive &&
        hasLineOfSight(unit.x, unit.y, target.x, target.y, this.obstacles)
      );

      if (target?.alive) {
        tickBotAbilities(sessionId, unit, runtime.ai, runtime, los ? target : null, now);
        updateAiPhase(runtime.ai, unit, targetUnit!, unitList, dt, los, now, this.obstacles);

        if (runtime.ai.phase === 'ult_charge' && runtime.ai.phaseTimer <= 0) {
          this.detonateKamikaze(sessionId, unit);
          continue;
        }
      }

      const intent = computeAiIntent(
        runtime.ai,
        unit,
        target?.alive ? targetUnit! : null,
        unitList,
        now,
        this.obstacles,
      );
      let speed = getMoveSpeedPxPerSec(unit.chassisId as ChassisId);
      if (unit.overloaded) {
        speed *= 1 + balance.timings.overload.speedBonus;
      }
      if (runtime.ai.phase === 'ult_panic') {
        speed *= 1 + balance.ults.coward.speedBonus;
      }

      applySteeredMovement(
        unit,
        intent.navGoalX,
        intent.navGoalY,
        intent.aimAngle,
        speed,
        intent.moveSpeedMul,
        dt,
        this.obstacles,
        this.state.arenaWidth,
        this.state.arenaHeight,
      );

      noticeMovement(runtime.ai, unit, dt, this.obstacles);

      unit.aiMood = runtime.ai.moodLabel;

      if (target?.alive) {
        const fireLos = hasLineOfSight(
          unit.x,
          unit.y,
          target.x,
          target.y,
          this.obstacles,
        );
        this.tryFire(sessionId, unit, target, runtime, now, intent, fireLos);
      }
    }

    this.refreshCounts();
  }

  private tryFire(
    attackerId: string,
    attacker: UnitState,
    target: UnitState,
    runtime: UnitRuntime,
    now: number,
    intent: { canFire: boolean; facingThreshold: number },
    hasLos: boolean,
  ) {
    const sniperUlt = consumeSniperUlt(runtime.ai, now);
    const canFireNow = intent.canFire || sniperUlt;
    if (!canFireNow || runtime.fireCooldown > 0 || !hasLos) return;

    const weaponId = attacker.weaponId as WeaponId;
    const range = getWeaponRange(weaponId);
    const dist = distance(attacker.x, attacker.y, target.x, target.y);
    const hitRadius =
      getHitboxRadius(attacker.chassisId as ChassisId) +
      getHitboxRadius(target.chassisId as ChassisId);

    if (!sniperUlt && dist > range + hitRadius) return;

    const aimAngle = Math.atan2(target.y - attacker.y, target.x - attacker.x);
    if (!sniperUlt && angleDiff(attacker.rotation, aimAngle) > intent.facingThreshold) {
      return;
    }

    runtime.fireCooldown = sniperUlt
      ? 0.6
      : getFireIntervalSec(weaponId, attacker.overloaded);
    attacker.lastFireAt = now;

    if (attacker.personalityId === 'coward') {
      onCowardShotFired(runtime.ai);
    }

    if (now < (this.runtimes.get(target.sessionId)?.invulnerableUntil ?? 0)) {
      return;
    }

    let damage = computeAttackDamage(
      {
        personalityId: attacker.personalityId,
        weaponId: attacker.weaponId as WeaponId,
        overloaded: attacker.overloaded,
        x: attacker.x,
        y: attacker.y,
      },
      target,
      runtime.ai.phase,
      isBerserkUltActive(runtime.ai, now),
      sniperUlt,
    );

    const targetRuntime = this.runtimes.get(target.sessionId);
    if (targetRuntime) {
      recordAiDamage(targetRuntime.ai, attackerId, now, attacker.x, attacker.y);
      damage = absorbShieldDamage(targetRuntime.ai, damage);
    }

    if (damage <= 0) return;

    target.hp = Math.max(0, target.hp - damage);

    if (target.hp <= 0) {
      this.killUnit(target.sessionId, attackerId);
    }
  }

  private detonateKamikaze(sessionId: string, unit: UnitState) {
    const ult = balance.ults.kamikaze;
    const baseRadius = 120 * ult.explosionRadiusMultiplier;

    for (const [otherId, other] of this.state.units.entries()) {
      if (!other.alive) continue;
      const dist = distance(unit.x, unit.y, other.x, other.y);
      if (dist > baseRadius) continue;

      const falloff = 1 - dist / baseRadius;
      const dmg =
        ult.damageCenterMin +
        (ult.damageCenterMax - ult.damageCenterMin) * falloff;
      const otherRuntime = this.runtimes.get(otherId);
      let finalDmg = dmg;
      if (otherRuntime) {
        finalDmg = absorbShieldDamage(otherRuntime.ai, finalDmg);
        if (otherId !== sessionId) {
          recordAiDamage(otherRuntime.ai, sessionId, Date.now(), unit.x, unit.y);
        }
      }
      if (finalDmg <= 0) continue;

      other.hp = Math.max(0, other.hp - finalDmg);
      if (other.hp <= 0 && otherId !== sessionId) {
        this.killUnit(otherId, sessionId);
      }
    }

    const runtime = this.runtimes.get(sessionId);
    unit.alive = false;
    unit.hp = 0;
    unit.respawnInSec = balance.timings.respawnSec;
    unit.aiMood = '';
    if (runtime) {
      runtime.ai.targetSessionId = null;
      runtime.ai.phase = 'approach';
      runtime.ai.moodLabel = '';
    }
  }

  private killUnit(victimId: string, killerId: string) {
    const victim = this.state.units.get(victimId);
    const killer = this.state.units.get(killerId);
    if (!victim || !victim.alive) return;

    victim.alive = false;
    victim.respawnInSec = balance.timings.respawnSec;
    victim.hp = 0;
    victim.aiMood = '';

    const victimRuntime = this.runtimes.get(victimId);
    if (victimRuntime) {
      victimRuntime.lastKillerId = killerId;
      victimRuntime.ai.targetSessionId = null;
      victimRuntime.ai.phase = 'approach';
      victimRuntime.ai.moodLabel = '';
    }

    if (killer && killer.alive) {
      killer.kills += 1;
      killer.streak += 1;
    }
  }

  private respawnUnit(sessionId: string, unit: UnitState) {
    const chassis = getChassis(unit.chassisId as ChassisId);
    const runtime = this.runtimes.get(sessionId);
    if (!runtime) return;

    const spawn = this.pickRespawnPoint(sessionId, runtime);
    const now = Date.now();

    unit.alive = true;
    unit.hp = chassis.hp;
    unit.maxHp = chassis.hp;
    unit.x = spawn.x;
    unit.y = spawn.y;
    unit.respawnInSec = 0;
    unit.streak = 0;
    unit.lastFireAt = 0;
    unit.aiMood = 'МСТИТ';
    runtime.ai = createAiRuntime();
    initRevengeAi(runtime.ai, runtime.lastKillerId, now);
    runtime.fireCooldown = 0;
    runtime.invulnerableUntil = now + balance.timings.invulnerabilityAfterRespawnSec * 1000;
  }

  private pickRespawnPoint(sessionId: string, runtime: UnitRuntime) {
    const killer = runtime.lastKillerId
      ? this.state.units.get(runtime.lastKillerId)
      : null;
    const self = this.state.units.get(sessionId);
    const radius = self
      ? getHitboxRadius(self.chassisId as ChassisId)
      : 20;

    let best = pickClearSpawn(
      this.state.arenaWidth,
      this.state.arenaHeight,
      radius,
      this.obstacles,
    );
    let bestScore = -Infinity;

    for (let i = 0; i < 16; i++) {
      const candidate = pickClearSpawn(
        this.state.arenaWidth,
        this.state.arenaHeight,
        radius,
        this.obstacles,
      );
      if (!isNavigablePoint(candidate.x, candidate.y, radius, this.obstacles)) {
        continue;
      }
      let score = 0;

      for (const [otherId, other] of this.state.units.entries()) {
        if (otherId === sessionId || !other.alive) continue;
        const dist = distance(candidate.x, candidate.y, other.x, other.y);
        if (dist < balance.respawn.minEnemyDistancePx) {
          score -= 1000 - dist;
        } else {
          score += dist;
        }
      }

      if (killer?.alive) {
        const angleToCandidate = Math.atan2(
          candidate.y - killer.y,
          candidate.x - killer.x,
        );
        const angleToKiller = Math.atan2(
          killer.y - candidate.y,
          killer.x - candidate.x,
        );
        const angleDiffVal = Math.abs(angleToCandidate - angleToKiller);
        if (angleDiffVal < (balance.respawn.avoidKillerSectorDeg * Math.PI) / 180) {
          score -= 500;
        }
      }

      if (score > bestScore) {
        bestScore = score;
        best = candidate;
      }
    }

    return best;
  }

  private handleOverload(sessionId: string) {
    const unit = this.state.units.get(sessionId);
    const runtime = this.runtimes.get(sessionId);
    if (!unit || !runtime || !unit.alive) return;

    const now = Date.now();
    if (now < runtime.overloadReadyAt) return;

    runtime.overloadEndsAt = now + balance.timings.overload.durationSec * 1000;
    runtime.overloadReadyAt = now + balance.timings.overload.cooldownSec * 1000;
    unit.overloaded = true;
  }

  private handleUlt(sessionId: string) {
    const unit = this.state.units.get(sessionId);
    if (!unit || !unit.alive) return;
    unit.rotation += 0.5;
  }

  private refreshCounts() {
    const units = [...this.state.units.values()];
    this.state.onlineCount = this.clients.length;
    this.state.aliveCount = units.filter((u) => u.alive).length;
  }
}

export type { ServerMessage };
