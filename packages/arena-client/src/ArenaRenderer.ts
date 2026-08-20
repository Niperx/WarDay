import { Application, Container, Graphics, Text } from 'pixi.js';
import {
  ArenaState,
  CHASSIS_VISUAL,
  UnitState,
  parseHexColor,
  type ChassisId,
} from '@warday/shared';

interface UnitView {
  container: Container;
  body: Graphics;
  glow: Graphics;
  nameTag: Text;
  sessionId: string;
  renderX: number;
  renderY: number;
}

export class ArenaRenderer {
  readonly app: Application;
  readonly world: Container;

  private arenaGfx!: Graphics;
  private unitsLayer = new Container();
  private unitViews = new Map<string, UnitView>();
  private arenaWidth = 1800;
  private arenaHeight = 1000;

  private constructor(app: Application) {
    this.app = app;
    this.world = new Container();
    app.stage.addChild(this.world);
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
    return renderer;
  }

  syncState(state: ArenaState) {
    this.arenaWidth = state.arenaWidth;
    this.arenaHeight = state.arenaHeight;
    this.drawArena();

    const aliveIds = new Set<string>();

    state.units.forEach((unit, sessionId) => {
      aliveIds.add(sessionId);
      let view = this.unitViews.get(sessionId);
      if (!view) {
        view = this.createUnitView(sessionId, unit);
        this.unitViews.set(sessionId, view);
        this.unitsLayer.addChild(view.container);
      }
      this.updateUnitView(view, unit);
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
    nameTag.y = -24;

    container.addChild(glow, body, nameTag);

    return {
      container,
      body,
      glow,
      nameTag,
      sessionId,
      renderX: unit.x,
      renderY: unit.y,
    };
  }

  private updateUnitView(view: UnitView, unit: UnitState) {
    const lerp = 0.22;
    view.renderX += (unit.x - view.renderX) * lerp;
    view.renderY += (unit.y - view.renderY) * lerp;

    view.container.x = view.renderX;
    view.container.y = view.renderY;
    view.container.rotation = unit.rotation;

    const chassisId = unit.chassisId as ChassisId;
    const visual = CHASSIS_VISUAL[chassisId] ?? CHASSIS_VISUAL.mech;
    const accent = parseHexColor(unit.color);
    const alpha = unit.alive ? 1 : 0.35;

    view.body.clear();
    view.glow.clear();

    if (unit.overloaded) {
      view.glow.circle(0, 0, visual.radius + 10);
      view.glow.fill({ color: accent, alpha: 0.18 });
    }

    if (!unit.alive) {
      view.glow.circle(0, 0, visual.radius + 6);
      view.glow.fill({ color: 0x334455, alpha: 0.25 });
    }

    this.drawChassisBody(view.body, chassisId, visual.radius, accent, alpha);

    view.nameTag.text = unit.name;
    view.nameTag.alpha = unit.alive ? 0.85 : 0.45;
  }

  private drawChassisBody(
    g: Graphics,
    chassisId: ChassisId,
    radius: number,
    accent: number,
    alpha: number,
  ) {
    g.fill({ color: 0x12121c, alpha });

    if (chassisId === 'drone') {
      g.moveTo(radius, 0);
      g.lineTo(-radius * 0.6, radius * 0.55);
      g.lineTo(-radius * 0.4, 0);
      g.lineTo(-radius * 0.6, -radius * 0.55);
      g.closePath();
      g.fill();
      g.circle(-radius * 0.55, 0, radius * 0.18);
      g.fill({ color: accent, alpha: 0.9 });
      return;
    }

    if (chassisId === 'tank') {
      g.roundRect(-radius, -radius * 0.72, radius * 2, radius * 1.44, 6);
      g.fill();
      g.roundRect(radius * 0.2, -radius * 0.18, radius * 0.95, radius * 0.36, 3);
      g.fill({ color: accent, alpha: 0.85 });
      return;
    }

    g.roundRect(-radius * 0.75, -radius * 0.85, radius * 1.5, radius * 1.7, 5);
    g.fill();
    g.rect(radius * 0.2, -radius * 0.12, radius * 0.9, radius * 0.24);
    g.fill({ color: accent, alpha: 0.9 });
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

    // Placeholder obstacles
    const obstacles = [
      { x: cx - 280, y: cy - 120, w: 120, h: 48 },
      { x: cx + 160, y: cy - 180, w: 90, h: 90 },
      { x: cx - 80, y: cy + 140, w: 140, h: 56 },
      { x: cx + 320, y: cy + 60, w: 100, h: 44 },
      { x: cx - 420, y: cy + 40, w: 80, h: 80 },
    ];

    for (const obs of obstacles) {
      this.arenaGfx.roundRect(obs.x, obs.y, obs.w, obs.h, 6);
      this.arenaGfx.fill({ color: 0x161622 });
      this.arenaGfx.stroke({ color: 0x446688, width: 1, alpha: 0.45 });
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
