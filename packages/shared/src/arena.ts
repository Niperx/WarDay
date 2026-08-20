import { balance, randomOvalPoint } from './balance.js';
import type { ChassisId } from './types.js';

export interface ObstacleRect {
  x: number;
  y: number;
  w: number;
  h: number;
}

export function getDefaultObstacles(arenaWidth: number, arenaHeight: number): ObstacleRect[] {
  const cx = arenaWidth / 2;
  const cy = arenaHeight / 2;
  const t = 40; // толщина «стены» коридора

  // Схема: поперечные и продольные стены с проходами → лабиринт из коридоров
  //   [=======] gap [=======]   верх
  //   |         | |         |   боковины (разрыв по центру высоты)
  //   |    |    | |    |    |   центральный spine
  //   [=======] gap [=======]   низ
  return [
    // Верхняя поперечная стена — проход по центру (~200 px)
    { x: cx - 500, y: cy - 215, w: 380, h: t },
    { x: cx + 120, y: cy - 215, w: 380, h: t },

    // Нижняя поперечная
    { x: cx - 500, y: cy + 175, w: 380, h: t },
    { x: cx + 120, y: cy + 175, w: 380, h: t },

    // Левая продольная — горизонтальный проход посередине
    { x: cx - 410, y: cy - 290, w: t, h: 230 },
    { x: cx - 410, y: cy + 60, w: t, h: 230 },

    // Правая продольная
    { x: cx + 370, y: cy - 290, w: t, h: 230 },
    { x: cx + 370, y: cy + 60, w: t, h: 230 },

    // Центральный spine — два коридора слева/справа, проход по центру
    { x: cx - t / 2, y: cy - 260, w: t, h: 190 },
    { x: cx - t / 2, y: cy + 70, w: t, h: 190 },

    // Доп. боковые «галереи» — длинные ниши
    { x: cx - 260, y: cy - 95, w: 180, h: t },
    { x: cx + 80, y: cy + 55, w: 180, h: t },
  ];
}

/** Открытые точки коридоров для патруля — не внутри стен. */
export function getSearchWaypoints(arenaWidth: number, arenaHeight: number): { x: number; y: number }[] {
  const cx = arenaWidth / 2;
  const cy = arenaHeight / 2;
  return [
    { x: cx, y: cy },
    { x: cx - 200, y: cy },
    { x: cx + 200, y: cy },
    { x: cx - 200, y: cy - 330 },
    { x: cx + 200, y: cy - 330 },
    { x: cx - 200, y: cy + 330 },
    { x: cx + 200, y: cy + 330 },
    { x: cx - 200, y: cy - 145 },
    { x: cx + 200, y: cy - 145 },
    { x: cx - 200, y: cy + 145 },
    { x: cx + 200, y: cy + 145 },
    { x: cx - 530, y: cy },
    { x: cx + 530, y: cy },
    { x: cx, y: cy - 330 },
    { x: cx, y: cy + 330 },
  ];
}

export function isNavigablePoint(
  x: number,
  y: number,
  radius: number,
  obstacles: ObstacleRect[],
): boolean {
  return !circleOverlapsAnyObstacle(x, y, radius + 4, obstacles);
}

export function pickSearchWaypoint(
  fromX: number,
  fromY: number,
  radius: number,
  obstacles: ObstacleRect[],
  arenaWidth: number,
  arenaHeight: number,
  avoidX?: number,
  avoidY?: number,
): { x: number; y: number } {
  const points = getSearchWaypoints(arenaWidth, arenaHeight).filter((p) =>
    isNavigablePoint(p.x, p.y, radius, obstacles),
  );

  const usable = points.filter((p) => {
    if (avoidX === undefined || avoidY === undefined) return true;
    return Math.hypot(p.x - avoidX, p.y - avoidY) > 80;
  });

  const pool = usable.length > 0 ? usable : points;
  if (pool.length === 0) {
    return { x: arenaWidth / 2, y: arenaHeight / 2 };
  }

  const visible = pool.filter((p) => hasLineOfSight(fromX, fromY, p.x, p.y, obstacles));
  const candidates = visible.length > 0 ? visible : pool;
  return candidates[Math.floor(Math.random() * candidates.length)];
}

export function pickClearSpawn(
  arenaWidth: number,
  arenaHeight: number,
  radius: number,
  obstacles: ObstacleRect[],
  margin = 60,
): { x: number; y: number } {
  for (let i = 0; i < 24; i++) {
    const p = randomOvalPoint(arenaWidth, arenaHeight, margin);
    if (isNavigablePoint(p.x, p.y, radius, obstacles)) {
      return p;
    }
  }
  return pickSearchWaypoint(
    arenaWidth / 2,
    arenaHeight / 2,
    radius,
    obstacles,
    arenaWidth,
    arenaHeight,
  );
}

export function normalizeAngle(angle: number): number {
  let a = angle;
  while (a > Math.PI) a -= Math.PI * 2;
  while (a < -Math.PI) a += Math.PI * 2;
  return a;
}

export function lerpAngle(current: number, target: number, maxStep: number): number {
  const diff = normalizeAngle(target - current);
  if (Math.abs(diff) <= maxStep) {
    return target;
  }
  return current + Math.sign(diff) * maxStep;
}

export function getTurnRateRadPerSec(chassisId: ChassisId): number {
  const turnSec = balance.ai.turnToTargetSec[chassisId];
  return Math.PI / turnSec;
}

export function angleDiff(a: number, b: number): number {
  return Math.abs(normalizeAngle(a - b));
}

function circleRectOverlap(
  cx: number,
  cy: number,
  radius: number,
  rect: ObstacleRect,
): boolean {
  const nearestX = Math.max(rect.x, Math.min(cx, rect.x + rect.w));
  const nearestY = Math.max(rect.y, Math.min(cy, rect.y + rect.h));
  const dx = cx - nearestX;
  const dy = cy - nearestY;
  return dx * dx + dy * dy < radius * radius;
}

function pushCircleOutOfRect(
  cx: number,
  cy: number,
  radius: number,
  rect: ObstacleRect,
): { x: number; y: number } {
  const nearestX = Math.max(rect.x, Math.min(cx, rect.x + rect.w));
  const nearestY = Math.max(rect.y, Math.min(cy, rect.y + rect.h));
  const dx = cx - nearestX;
  const dy = cy - nearestY;
  const distSq = dx * dx + dy * dy;

  if (distSq === 0) {
    const left = cx - rect.x;
    const right = rect.x + rect.w - cx;
    const top = cy - rect.y;
    const bottom = rect.y + rect.h - cy;
    const minPen = Math.min(left, right, top, bottom);
    if (minPen === left) return { x: rect.x - radius - 0.5, y: cy };
    if (minPen === right) return { x: rect.x + rect.w + radius + 0.5, y: cy };
    if (minPen === top) return { x: cx, y: rect.y - radius - 0.5 };
    return { x: cx, y: rect.y + rect.h + radius + 0.5 };
  }

  const dist = Math.sqrt(distSq);
  const overlap = radius - dist;
  return {
    x: cx + (dx / dist) * overlap,
    y: cy + (dy / dist) * overlap,
  };
}

export function resolveCircleObstacles(
  x: number,
  y: number,
  radius: number,
  obstacles: ObstacleRect[],
): { x: number; y: number } {
  let px = x;
  let py = y;

  for (let pass = 0; pass < 3; pass++) {
    for (const rect of obstacles) {
      if (circleRectOverlap(px, py, radius, rect)) {
        const pushed = pushCircleOutOfRect(px, py, radius, rect);
        px = pushed.x;
        py = pushed.y;
      }
    }
  }

  return { x: px, y: py };
}

function segmentIntersectsRect(
  x1: number,
  y1: number,
  x2: number,
  y2: number,
  rect: ObstacleRect,
): boolean {
  const pad = 2;
  const rx = rect.x - pad;
  const ry = rect.y - pad;
  const rw = rect.w + pad * 2;
  const rh = rect.h + pad * 2;

  if (x1 >= rx && x1 <= rx + rw && y1 >= ry && y1 <= ry + rh) return true;
  if (x2 >= rx && x2 <= rx + rw && y2 >= ry && y2 <= ry + rh) return true;

  const edges = [
    [rx, ry, rx + rw, ry],
    [rx + rw, ry, rx + rw, ry + rh],
    [rx + rw, ry + rh, rx, ry + rh],
    [rx, ry + rh, rx, ry],
  ] as const;

  for (const [ax, ay, bx, by] of edges) {
    if (segmentsIntersect(x1, y1, x2, y2, ax, ay, bx, by)) {
      return true;
    }
  }

  return false;
}

function segmentsIntersect(
  x1: number,
  y1: number,
  x2: number,
  y2: number,
  x3: number,
  y3: number,
  x4: number,
  y4: number,
): boolean {
  const denom = (x1 - x2) * (y3 - y4) - (y1 - y2) * (x3 - x4);
  if (Math.abs(denom) < 1e-9) return false;

  const t = ((x1 - x3) * (y3 - y4) - (y1 - y3) * (x3 - x4)) / denom;
  const u = -((x1 - x2) * (y1 - y3) - (y1 - y2) * (x1 - x3)) / denom;
  return t >= 0 && t <= 1 && u >= 0 && u <= 1;
}

export function hasLineOfSight(
  x1: number,
  y1: number,
  x2: number,
  y2: number,
  obstacles: ObstacleRect[],
  beamRadius = 5,
): boolean {
  const dist = Math.hypot(x2 - x1, y2 - y1);
  if (dist < 1) return true;

  const inset = Math.min(10, dist * 0.08);
  const steps = Math.max(6, Math.ceil(dist / 5));

  for (let i = 1; i < steps; i++) {
    const t = i / steps;
    const along = t * dist;
    if (along < inset || along > dist - inset) continue;
    const px = x1 + (x2 - x1) * t;
    const py = y1 + (y2 - y1) * t;
    for (const rect of obstacles) {
      if (circleRectOverlap(px, py, beamRadius, rect)) {
        return false;
      }
    }
  }

  for (const rect of obstacles) {
    if (segmentIntersectsRect(x1, y1, x2, y2, rect)) {
      return false;
    }
  }
  return true;
}

export function moveWithObstacles(
  x: number,
  y: number,
  dx: number,
  dy: number,
  radius: number,
  obstacles: ObstacleRect[],
): { x: number; y: number } {
  const resolved = resolveCircleObstacles(x + dx, y + dy, radius, obstacles);
  const moved = Math.hypot(resolved.x - x, resolved.y - y);
  const intended = Math.hypot(dx, dy);

  if (moved >= intended * 0.82) {
    return resolved;
  }

  const slideX = resolveCircleObstacles(x + dx, y, radius, obstacles);
  const slideY = resolveCircleObstacles(x, y + dy, radius, obstacles);
  const movedX = Math.hypot(slideX.x - x, slideX.y - y);
  const movedY = Math.hypot(slideY.x - x, slideY.y - y);

  if (movedX > movedY && movedX > moved) {
    return slideX;
  }
  if (movedY > moved) {
    return slideY;
  }
  return resolved;
}

function bypassSamplePoints(expanded: ObstacleRect): { x: number; y: number }[] {
  const { x, y, w, h } = expanded;
  return [
    { x, y },
    { x: x + w, y },
    { x: x + w, y: y + h },
    { x, y: y + h },
    { x: x + w * 0.5, y },
    { x: x + w * 0.5, y: y + h },
    { x, y: y + h * 0.5 },
    { x: x + w, y: y + h * 0.5 },
  ];
}

function nearestClearance(
  cx: number,
  cy: number,
  radius: number,
  obstacles: ObstacleRect[],
): number {
  let min = Infinity;
  for (const rect of obstacles) {
    const nx = Math.max(rect.x, Math.min(cx, rect.x + rect.w));
    const ny = Math.max(rect.y, Math.min(cy, rect.y + rect.h));
    min = Math.min(min, Math.hypot(cx - nx, cy - ny) - radius);
  }
  return min === Infinity ? 999 : min;
}

function getObstacleRepulsion(
  cx: number,
  cy: number,
  radius: number,
  obstacles: ObstacleRect[],
): { x: number; y: number } {
  const range = balance.ai.obstacleRepulsionRadiusPx;
  let rx = 0;
  let ry = 0;

  for (const rect of obstacles) {
    const nx = Math.max(rect.x, Math.min(cx, rect.x + rect.w));
    const ny = Math.max(rect.y, Math.min(cy, rect.y + rect.h));
    let dx = cx - nx;
    let dy = cy - ny;
    let dist = Math.hypot(dx, dy);

    if (dist < 0.001) {
      const left = cx - rect.x;
      const right = rect.x + rect.w - cx;
      const top = cy - rect.y;
      const bottom = rect.y + rect.h - cy;
      const minPen = Math.min(left, right, top, bottom);
      if (minPen === left) {
        dx = -1;
        dy = 0;
      } else if (minPen === right) {
        dx = 1;
        dy = 0;
      } else if (minPen === top) {
        dx = 0;
        dy = -1;
      } else {
        dx = 0;
        dy = 1;
      }
      dist = 1;
    }

    if (dist < range) {
      const t = 1 - dist / range;
      const force = t * t * 2.4;
      rx += (dx / dist) * force;
      ry += (dy / dist) * force;
    }
  }

  return { x: rx, y: ry };
}

function moveWithObstaclesGoalAware(
  x: number,
  y: number,
  dx: number,
  dy: number,
  radius: number,
  obstacles: ObstacleRect[],
  goalX: number,
  goalY: number,
): { x: number; y: number } {
  const direct = moveWithObstacles(x, y, dx, dy, radius, obstacles);
  const intended = Math.hypot(dx, dy);
  const moved = Math.hypot(direct.x - x, direct.y - y);

  if (moved >= intended * 0.82) {
    return direct;
  }

  const toGoalX = goalX - x;
  const toGoalY = goalY - y;
  let best = direct;
  let bestProgress = (direct.x - x) * toGoalX + (direct.y - y) * toGoalY;

  for (const rect of obstacles) {
    if (!circleRectOverlap(x + dx, y + dy, radius, rect) && !circleRectOverlap(x, y, radius, rect)) {
      continue;
    }

    const nearestX = Math.max(rect.x, Math.min(x, rect.x + rect.w));
    const nearestY = Math.max(rect.y, Math.min(y, rect.y + rect.h));
    let nnx = x - nearestX;
    let nny = y - nearestY;
    const nd = Math.hypot(nnx, nny) || 1;
    nnx /= nd;
    nny /= nd;

    const tangents: [number, number][] = [
      [-nny, nnx],
      [nny, -nnx],
    ];

    for (const [tx, ty] of tangents) {
      const slide = moveWithObstacles(x, y, tx * intended, ty * intended, radius, obstacles);
      const progress = (slide.x - x) * toGoalX + (slide.y - y) * toGoalY;
      if (progress > bestProgress) {
        bestProgress = progress;
        best = slide;
      }
    }
  }

  return best;
}

function findBestMoveAngle(
  x: number,
  y: number,
  goalX: number,
  goalY: number,
  radius: number,
  obstacles: ObstacleRect[],
): number {
  const toGoal = Math.atan2(goalY - y, goalX - x);
  const margin = radius + balance.ai.obstacleAvoidMarginPx;
  const lookDist = radius + balance.ai.obstacleAvoidLookAheadPx;

  if (!segmentPathBlocked(x, y, goalX, goalY, margin, obstacles)) {
    const rep = getObstacleRepulsion(x, y, radius, obstacles);
    if (Math.hypot(rep.x, rep.y) < 0.08) {
      return toGoal;
    }
    return Math.atan2(Math.sin(toGoal) + rep.y, Math.cos(toGoal) + rep.x);
  }

  const bypass = findBypassWaypoint(x, y, goalX, goalY, margin, obstacles);
  const steerX = bypass?.x ?? goalX;
  const steerY = bypass?.y ?? goalY;
  const baseAngle = Math.atan2(steerY - y, steerX - x);

  const samples = 23;
  let bestAngle = baseAngle;
  let bestScore = -Infinity;

  for (let i = 0; i < samples; i++) {
    const offset = (i / (samples - 1) - 0.5) * 2.3;
    const angle = baseAngle + offset;
    const tx = x + Math.cos(angle) * lookDist;
    const ty = y + Math.sin(angle) * lookDist;

    if (circleOverlapsAnyObstacle(tx, ty, radius, obstacles)) {
      continue;
    }

    const alignGoal = Math.cos(normalizeAngle(angle - toGoal));
    const clearance = nearestClearance(tx, ty, radius, obstacles);
    const rep = getObstacleRepulsion(tx, ty, radius, obstacles);
    const score =
      alignGoal * 1.5 + Math.min(clearance, 90) * 0.03 - Math.hypot(rep.x, rep.y) * 0.4;

    if (score > bestScore) {
      bestScore = score;
      bestAngle = angle;
    }
  }

  return bestAngle;
}

/** Движение к цели с подшагами, отталкиванием от стен и скольжением вдоль них. */
export function moveTowardGoal(
  x: number,
  y: number,
  goalX: number,
  goalY: number,
  maxStep: number,
  radius: number,
  obstacles: ObstacleRect[],
): { x: number; y: number; moveAngle: number } {
  const substeps = balance.ai.movementSubsteps;
  const subStep = maxStep / substeps;
  let px = x;
  let py = y;

  for (let s = 0; s < substeps; s++) {
    const angle = findBestMoveAngle(px, py, goalX, goalY, radius, obstacles);
    const rep = getObstacleRepulsion(px, py, radius, obstacles);
    let mx = Math.cos(angle) + rep.x;
    let my = Math.sin(angle) + rep.y;
    const len = Math.hypot(mx, my);
    if (len > 0.001) {
      mx /= len;
      my /= len;
    }

    const moved = moveWithObstaclesGoalAware(
      px,
      py,
      mx * subStep,
      my * subStep,
      radius,
      obstacles,
      goalX,
      goalY,
    );
    px = moved.x;
    py = moved.y;
  }

  const delta = Math.hypot(px - x, py - y);
  const moveAngle =
    delta > 0.01 ? Math.atan2(py - y, px - x) : Math.atan2(goalY - y, goalX - x);
  return { x: px, y: py, moveAngle };
}

function expandRect(rect: ObstacleRect, margin: number): ObstacleRect {
  return {
    x: rect.x - margin,
    y: rect.y - margin,
    w: rect.w + margin * 2,
    h: rect.h + margin * 2,
  };
}

function circleOverlapsAnyObstacle(
  cx: number,
  cy: number,
  radius: number,
  obstacles: ObstacleRect[],
): boolean {
  for (const rect of obstacles) {
    if (circleRectOverlap(cx, cy, radius, rect)) {
      return true;
    }
  }
  return false;
}

function segmentPathBlocked(
  x1: number,
  y1: number,
  x2: number,
  y2: number,
  margin: number,
  obstacles: ObstacleRect[],
): boolean {
  for (const rect of obstacles) {
    if (segmentIntersectsRect(x1, y1, x2, y2, expandRect(rect, margin))) {
      return true;
    }
  }
  return false;
}

function findBypassWaypoint(
  x: number,
  y: number,
  goalX: number,
  goalY: number,
  margin: number,
  obstacles: ObstacleRect[],
): { x: number; y: number } | null {
  let blocker: ObstacleRect | null = null;
  let blockerDist = Infinity;

  for (const rect of obstacles) {
    if (!segmentIntersectsRect(x, y, goalX, goalY, expandRect(rect, margin))) {
      continue;
    }
    const cx = rect.x + rect.w / 2;
    const cy = rect.y + rect.h / 2;
    const d = Math.hypot(cx - x, cy - y);
    if (d < blockerDist) {
      blockerDist = d;
      blocker = rect;
    }
  }

  if (!blocker) {
    return null;
  }

  const expanded = expandRect(blocker, margin);
  const points = bypassSamplePoints(expanded);

  let best: { x: number; y: number } | null = null;
  let bestScore = Infinity;

  for (const point of points) {
    if (segmentPathBlocked(x, y, point.x, point.y, margin, obstacles)) {
      continue;
    }
    const score =
      Math.hypot(point.x - x, point.y - y) + Math.hypot(goalX - point.x, goalY - point.y);
    if (score < bestScore) {
      bestScore = score;
      best = point;
    }
  }

  return best;
}

/** @deprecated используй moveTowardGoal */
export function findNavigationAngle(
  x: number,
  y: number,
  goalX: number,
  goalY: number,
  radius: number,
  obstacles: ObstacleRect[],
): number {
  return findBestMoveAngle(x, y, goalX, goalY, radius, obstacles);
}

function coverSamplePoints(rect: ObstacleRect, pad: number): { x: number; y: number }[] {
  const x = rect.x - pad;
  const y = rect.y - pad;
  const w = rect.w + pad * 2;
  const h = rect.h + pad * 2;
  return [
    { x: x + w * 0.5, y },
    { x: x + w, y: y + h * 0.5 },
    { x: x + w * 0.5, y: y + h },
    { x, y: y + h * 0.5 },
    { x, y },
    { x: x + w, y },
    { x: x + w, y: y + h },
    { x, y: y + h },
  ];
}

/** Точка укрытия: препятствие блокирует линию угрозы. */
export function findCoverPoint(
  x: number,
  y: number,
  threatX: number,
  threatY: number,
  radius: number,
  obstacles: ObstacleRect[],
): { x: number; y: number } | null {
  let best: { x: number; y: number } | null = null;
  let bestScore = Infinity;

  for (const rect of obstacles) {
    for (const point of coverSamplePoints(rect, radius + 6)) {
      if (circleOverlapsAnyObstacle(point.x, point.y, radius, obstacles)) {
        continue;
      }
      if (hasLineOfSight(threatX, threatY, point.x, point.y, obstacles)) {
        continue;
      }
      const dist = Math.hypot(point.x - x, point.y - y);
      const threatDist = Math.hypot(point.x - threatX, point.y - threatY);
      const score = dist + threatDist * 0.15;
      if (score < bestScore) {
        bestScore = score;
        best = point;
      }
    }
  }

  return best;
}

/** Цель фланга — обход сбоку от прямой линии к цели. */
export function findFlankGoal(
  x: number,
  y: number,
  targetX: number,
  targetY: number,
  side: 1 | -1,
): { x: number; y: number } {
  const toTarget = Math.atan2(targetY - y, targetX - x);
  const dist = Math.min(Math.hypot(targetX - x, targetY - y) * 0.55, 260);
  const flankAngle = toTarget + side * 0.72;
  return {
    x: targetX - Math.cos(flankAngle) * dist,
    y: targetY - Math.sin(flankAngle) * dist,
  };
}

export function pickFlankSide(
  x: number,
  y: number,
  targetX: number,
  targetY: number,
  obstacles: ObstacleRect[],
  radius: number,
): 1 | -1 {
  const left = findFlankGoal(x, y, targetX, targetY, 1);
  const right = findFlankGoal(x, y, targetX, targetY, -1);
  const margin = radius + balance.ai.obstacleAvoidMarginPx;
  const leftBlocked = segmentPathBlocked(x, y, left.x, left.y, margin, obstacles);
  const rightBlocked = segmentPathBlocked(x, y, right.x, right.y, margin, obstacles);
  if (leftBlocked && !rightBlocked) return -1;
  if (rightBlocked && !leftBlocked) return 1;
  const cross = (targetX - x) * (0 - y) - (targetY - y) * (1 - x);
  return cross >= 0 ? 1 : -1;
}
