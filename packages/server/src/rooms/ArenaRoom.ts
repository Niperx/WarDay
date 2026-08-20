import { Room, Client } from 'colyseus';
import {
  ArenaState,
  UnitState,
  balance,
  clampToOval,
  getChassis,
  getMoveSpeedPxPerSec,
  randomOvalPoint,
  type ChassisId,
  type JoinOptions,
  type PlayerBuild,
  type ServerMessage,
  TICK_RATE_HZ,
} from '@warday/shared';

interface UnitRuntime {
  targetX: number;
  targetY: number;
  overloadEndsAt: number;
  overloadReadyAt: number;
  wanderTimer: number;
}

export class ArenaRoom extends Room<{ state: ArenaState }> {
  state = new ArenaState();
  private runtimes = new Map<string, UnitRuntime>();
  private phoneSessions = new Set<string>();

  onCreate() {
    this.state.arenaWidth = balance.meta.arena.widthPx;
    this.state.arenaHeight = balance.meta.arena.heightPx;

    this.onMessage('overload', (client) => this.handleOverload(client.sessionId));
    this.onMessage('ult', (client) => this.handleUlt(client.sessionId));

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
    const spawn = randomOvalPoint(this.state.arenaWidth, this.state.arenaHeight, 60);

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

    this.state.units.set(sessionId, unit);
    this.runtimes.set(sessionId, {
      targetX: spawn.x,
      targetY: spawn.y,
      overloadEndsAt: 0,
      overloadReadyAt: 0,
      wanderTimer: 0,
    });
  }

  private tick(deltaTimeMs: number) {
    const dt = deltaTimeMs / 1000;
    const now = Date.now();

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

      runtime.wanderTimer -= dt;
      if (runtime.wanderTimer <= 0) {
        const next = randomOvalPoint(this.state.arenaWidth, this.state.arenaHeight, 80);
        runtime.targetX = next.x;
        runtime.targetY = next.y;
        runtime.wanderTimer = 2 + Math.random() * 3;
      }

      this.moveUnit(unit, runtime, dt, now);
    }

    this.refreshCounts();
  }

  private moveUnit(unit: UnitState, runtime: UnitRuntime, dt: number, now: number) {
    const chassisId = unit.chassisId as ChassisId;
    let speed = getMoveSpeedPxPerSec(chassisId);

    if (unit.overloaded) {
      speed *= 1 + balance.timings.overload.speedBonus;
    }

    const dx = runtime.targetX - unit.x;
    const dy = runtime.targetY - unit.y;
    const dist = Math.hypot(dx, dy);

    if (dist > 4) {
      const step = Math.min(dist, speed * dt);
      unit.x += (dx / dist) * step;
      unit.y += (dy / dist) * step;
      unit.rotation = Math.atan2(dy, dx);
    }

    const clamped = clampToOval(unit.x, unit.y, this.state.arenaWidth, this.state.arenaHeight, 24);
    unit.x = clamped.x;
    unit.y = clamped.y;

    void now;
  }

  private respawnUnit(sessionId: string, unit: UnitState) {
    const chassis = getChassis(unit.chassisId as ChassisId);
    const spawn = randomOvalPoint(this.state.arenaWidth, this.state.arenaHeight, 60);
    const runtime = this.runtimes.get(sessionId);
    if (!runtime) return;

    unit.alive = true;
    unit.hp = chassis.hp;
    unit.maxHp = chassis.hp;
    unit.x = spawn.x;
    unit.y = spawn.y;
    unit.respawnInSec = 0;
    unit.streak = 0;
    runtime.targetX = spawn.x;
    runtime.targetY = spawn.y;
    runtime.wanderTimer = 1;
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
    // Placeholder: ult VFX hook for prototype
    unit.rotation += 0.5;
  }

  private refreshCounts() {
    const units = [...this.state.units.values()];
    this.state.onlineCount = this.clients.length;
    this.state.aliveCount = units.filter((u) => u.alive).length;
  }
}

export type { ServerMessage };
