import { Application, Container, Graphics, Text } from 'pixi.js';
import {
  ArenaState,
  CHASSIS_VISUAL,
  UnitState,
  getDefaultObstacles,
  hasLineOfSight,
  parseHexColor,
  type ChassisId,
  type PersonalityId,
  type WeaponId,
} from '@warday/shared';
import { drawUnitShape, tracerColor } from './drawUnit.js';
interface UnitView {
  container: Container;
  bodyLayer: Container;
  body: Graphics;
  glow: Graphics;
  nameTag: Text;
  sessionId: string;
  renderX: number;
  renderY: number;
  renderRotation: number;
  targetX: number;
  targetY: number;
  targetRotation: number;
  lastFireAt: number;
  lastHp: number;
  wasAlive: boolean;
  interpolate: boolean;
}

interface Tracer {
  gfx: Graphics;
  life: number;
}

interface BurstFx {
  gfx: Graphics;
  life: number;
  maxLife: number;
}

export class ArenaRenderer {
  readonly app: Application;
  readonly world: Container;

  private arenaGfx!: Graphics;
  private fxLayer = new Container();
  private unitsLayer = new Container();
  private unitViews = new Map<string, UnitView>();
  private tracers: Tracer[] = [];
  private bursts: BurstFx[] = [];
  private arenaWidth = 1800;
  private arenaHeight = 1000;

  private constructor(app: Application) {
    this.app = app;
    this.world = new Container();
    app.stage.addChild(this.world);
    this.world.addChild(this.fxLayer);
    this.world.addChild(this.unitsLayer);
  }

  static async create(host: HTMLElement): Promise<ArenaRenderer> {
    const app = new Application();
    await app.init({
      background: '#050508',
      antialias: true,
      resizeTo: host,
      resolution: window.devicePixelRatio || 1,
      autoDensity: true,
    });
    host.appendChild(app.canvas);

    const renderer = new ArenaRenderer(app);
    renderer.drawArena();
    renderer.centerWorld();
    window.addEventListener('resize', () => renderer.centerWorld());
    app.ticker.add(() => {
      renderer.tickFx();
      renderer.tickInterpolation();
    });
    return renderer;
  }

  private tickInterpolation() {
    const dt = this.app.ticker.deltaMS / 1000;
    const posSmooth = 1 - Math.exp(-14 * dt);
    const rotSmooth = 1 - Math.exp(-8 * dt);

    for (const view of this.unitViews.values()) {
      if (!view.interpolate) continue;

      view.renderX += (view.targetX - view.renderX) * posSmooth;
      view.renderY += (view.targetY - view.renderY) * posSmooth;

      let rotDiff = view.targetRotation - view.renderRotation;
      while (rotDiff > Math.PI) rotDiff -= Math.PI * 2;
      while (rotDiff < -Math.PI) rotDiff += Math.PI * 2;
      view.renderRotation += rotDiff * rotSmooth;

      view.container.x = view.renderX;
      view.container.y = view.renderY;
      view.bodyLayer.rotation = view.renderRotation;
    }
  }

  private tickFx() {
    const dt = this.app.ticker.deltaMS / 1000;
    for (let i = this.tracers.length - 1; i >= 0; i--) {
      const tracer = this.tracers[i];
      tracer.life -= dt;
      tracer.gfx.alpha = Math.max(0, tracer.life / 0.12);
      if (tracer.life <= 0) {
        this.fxLayer.removeChild(tracer.gfx);
        tracer.gfx.destroy();
        this.tracers.splice(i, 1);
      }
    }

    for (let i = this.bursts.length - 1; i >= 0; i--) {
      const burst = this.bursts[i];
      burst.life -= dt;
      const t = 1 - burst.life / burst.maxLife;
      burst.gfx.alpha = Math.max(0, 1 - t);
      burst.gfx.scale.set(1 + t * 1.6);
      if (burst.life <= 0) {
        this.fxLayer.removeChild(burst.gfx);
        burst.gfx.destroy();
        this.bursts.splice(i, 1);
      }
    }
  }

  syncState(state: ArenaState) {
    this.arenaWidth = state.arenaWidth;
    this.arenaHeight = state.arenaHeight;
    this.drawArena();

    const aliveIds = new Set<string>();
    const unitsById = new Map<string, UnitState>();

    state.units.forEach((unit, sessionId) => {
      unitsById.set(sessionId, unit);
    });

    state.units.forEach((unit, sessionId) => {
      aliveIds.add(sessionId);
      let view = this.unitViews.get(sessionId);
      if (!view) {
        view = this.createUnitView(sessionId, unit);
        this.unitViews.set(sessionId, view);
        this.unitsLayer.addChild(view.container);
      }
      this.updateUnitView(view, unit, unitsById);
    });

    for (const [sessionId, view] of this.unitViews) {
      if (!aliveIds.has(sessionId)) {
        this.unitsLayer.removeChild(view.container);
        view.container.destroy({ children: true });
        this.unitViews.delete(sessionId);
      }
    }
  }

  private createUnitView(sessionId: string, unit: UnitState): UnitView {
    const container = new Container();
    const bodyLayer = new Container();
    const glow = new Graphics();
    const body = new Graphics();
    const nameTag = new Text({
      text: unit.name,
      style: {
        fill: 0xb8f8ff,
        fontFamily: 'ui-monospace, Menlo, Consolas, monospace',
        fontSize: 11,
        stroke: { color: 0x001018, width: 2 },
      },
    });
    nameTag.anchor.set(0.5, 1);
    nameTag.y = -32;

    bodyLayer.addChild(glow, body);
    container.addChild(bodyLayer, nameTag);

    return {
      container,
      bodyLayer,
      body,
      glow,
      nameTag,
      sessionId,
      renderX: unit.x,
      renderY: unit.y,
      renderRotation: unit.rotation,
      targetX: unit.x,
      targetY: unit.y,
      targetRotation: unit.rotation,
      lastFireAt: unit.lastFireAt,
      lastHp: unit.hp,
      wasAlive: unit.alive,
      interpolate: unit.alive,
    };
  }

  private updateUnitView(
    view: UnitView,
    unit: UnitState,
    unitsById: Map<string, UnitState>,
  ) {
    const accent = parseHexColor(unit.color);
    const justDied = view.wasAlive && !unit.alive;
    const justRespawned = !view.wasAlive && unit.alive;

    if (justDied) {
      this.spawnDeathFx(view.renderX, view.renderY, accent);
      view.container.visible = false;
      view.interpolate = false;
    }

    if (justRespawned) {
      view.renderX = unit.x;
      view.renderY = unit.y;
      view.renderRotation = unit.rotation;
      view.targetX = unit.x;
      view.targetY = unit.y;
      view.targetRotation = unit.rotation;
      view.container.x = unit.x;
      view.container.y = unit.y;
      view.bodyLayer.rotation = unit.rotation;
      view.container.visible = true;
      view.interpolate = true;
      this.spawnRespawnFx(unit.x, unit.y, accent);
    }

    if (unit.alive) {
      view.targetX = unit.x;
      view.targetY = unit.y;
      view.targetRotation = unit.rotation;
    }

    view.wasAlive = unit.alive;

    if (!unit.alive) {
      view.lastHp = unit.hp;
      return;
    }

    const chassisId = unit.chassisId as ChassisId;

    const visual = CHASSIS_VISUAL[chassisId] ?? CHASSIS_VISUAL.mech;

    view.nameTag.style.fill = accent;
    view.nameTag.style.stroke = { color: 0x000810, width: 3 };

    view.body.clear();
    view.glow.clear();

    if (unit.overloaded) {
      view.glow.circle(0, 0, visual.radius + 12);
      view.glow.stroke({ color: accent, width: 2, alpha: 0.6 });
    }

    if (unit.hp < view.lastHp && unit.alive) {
      view.glow.circle(0, 0, visual.radius + 6);
      view.glow.fill({ color: 0xff3355, alpha: 0.4 });
    }

    if (unit.streak >= 3 && unit.alive) {
      view.glow.circle(0, 0, visual.radius + 14);
      view.glow.stroke({ color: accent, width: 1.5, alpha: 0.45 });
    }

    if (unit.lastFireAt > view.lastFireAt && unit.alive) {
      this.spawnTracer(view, unit, unitsById);
    }

    view.lastFireAt = unit.lastFireAt;
    view.lastHp = unit.hp;

    drawUnitShape(view.body, {
      chassisId,
      weaponId: unit.weaponId as WeaponId,
      personalityId: unit.personalityId as PersonalityId,
      accent,
      radius: visual.radius,
      alpha: 1,
      overloaded: unit.overloaded,
      streak: unit.streak,
    });

    const killLabel = unit.kills > 0 ? ` · ${unit.kills}K` : '';
    const streakLabel = unit.streak >= 3 ? ' ★' : '';
    const moodLabel = unit.aiMood ? ` [${unit.aiMood}]` : '';
    view.nameTag.text = `${unit.name}${killLabel}${streakLabel}${moodLabel}`;
    view.nameTag.alpha = 0.95;
  }

  private spawnBurstFx(x: number, y: number, color: number, maxLife: number, radius: number) {
    const gfx = new Graphics();
    gfx.x = x;
    gfx.y = y;
    gfx.circle(0, 0, radius);
    gfx.stroke({ color, width: 2, alpha: 0.85 });
    gfx.circle(0, 0, radius * 0.55);
    gfx.stroke({ color: 0xffffff, width: 1, alpha: 0.5 });
    this.fxLayer.addChild(gfx);
    this.bursts.push({ gfx, life: maxLife, maxLife });
  }

  private spawnDeathFx(x: number, y: number, accent: number) {
    this.spawnBurstFx(x, y, 0xff4466, 0.45, 18);
    this.spawnBurstFx(x, y, accent, 0.35, 12);
  }

  private spawnRespawnFx(x: number, y: number, accent: number) {
    this.spawnBurstFx(x, y, accent, 0.35, 14);
    this.spawnBurstFx(x, y, 0xffffff, 0.25, 8);
  }

  private spawnTracer(
    view: UnitView,
    unit: UnitState,
    unitsById: Map<string, UnitState>,
  ) {
    let endX = view.renderX + Math.cos(view.renderRotation) * 80;
    let endY = view.renderY + Math.sin(view.renderRotation) * 80;
    const obstacles = getDefaultObstacles(this.arenaWidth, this.arenaHeight);

    let bestDist = Infinity;
    for (const other of unitsById.values()) {
      if (other.sessionId === unit.sessionId || !other.alive) continue;
      const dist = Math.hypot(other.x - unit.x, other.y - unit.y);
      if (dist >= bestDist || dist > 520) continue;
      if (!hasLineOfSight(unit.x, unit.y, other.x, other.y, obstacles)) continue;
      bestDist = dist;
      endX = other.x;
      endY = other.y;
    }

    const color = tracerColor(unit.weaponId as WeaponId);
    const gfx = new Graphics();
    gfx.moveTo(view.renderX, view.renderY);
    gfx.lineTo(endX, endY);
    gfx.stroke({ color, width: 2.5, alpha: 0.9 });
    // Muzzle flash dot
    gfx.circle(view.renderX, view.renderY, 3);
    gfx.fill({ color: 0xffffff, alpha: 0.85 });
    this.fxLayer.addChild(gfx);
    this.tracers.push({ gfx, life: 0.12 });
  }

  private drawArena() {
    if (!this.arenaGfx) {
      this.arenaGfx = new Graphics();
      this.world.addChildAt(this.arenaGfx, 0);
    }

    const w = this.arenaWidth;
    const h = this.arenaHeight;
    const cx = w / 2;
    const cy = h / 2;

    this.arenaGfx.clear();

    this.arenaGfx.ellipse(cx, cy, w / 2, h / 2);
    this.arenaGfx.fill({ color: 0x0a0a12 });

    this.arenaGfx.ellipse(cx, cy, w / 2, h / 2);
    this.arenaGfx.stroke({ color: 0x00f0ff, width: 2, alpha: 0.35 });

    this.arenaGfx.ellipse(cx, cy, w / 2 - 18, h / 2 - 18);
    this.arenaGfx.stroke({ color: 0x00f0ff, width: 1, alpha: 0.12 });

    // Placeholder obstacles (shared with server collision)
    const obstacles = getDefaultObstacles(w, h);

    for (const obs of obstacles) {
      this.arenaGfx.roundRect(obs.x, obs.y, obs.w, obs.h, 6);
      this.arenaGfx.fill({ color: 0x2a3348 });
      this.arenaGfx.stroke({ color: 0x7aa0c8, width: 1.5, alpha: 0.72 });
      this.arenaGfx.roundRect(obs.x + 4, obs.y + 4, obs.w - 8, obs.h - 8, 4);
      this.arenaGfx.stroke({ color: 0x9ec4e8, width: 1, alpha: 0.18 });
    }

    this.centerWorld();
  }

  private centerWorld() {
    const scale = Math.min(
      (this.app.screen.width - 40) / this.arenaWidth,
      (this.app.screen.height - 40) / this.arenaHeight,
    );
    this.world.scale.set(scale);
    this.world.x = (this.app.screen.width - this.arenaWidth * scale) / 2;
    this.world.y = (this.app.screen.height - this.arenaHeight * scale) / 2;
  }
}
