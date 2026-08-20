import { balance } from './balance.js';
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
  return [
    { x: cx - 280, y: cy - 120, w: 120, h: 48 },
    { x: cx + 160, y: cy - 180, w: 90, h: 90 },
    { x: cx - 80, y: cy + 140, w: 140, h: 56 },
    { x: cx + 320, y: cy + 60, w: 100, h: 44 },
    { x: cx - 420, y: cy + 40, w: 80, h: 80 },
  ];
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
): boolean {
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
  let nx = x + dx;
  let ny = y + dy;

  const resolved = resolveCircleObstacles(nx, ny, radius, obstacles);
  nx = resolved.x;
  ny = resolved.y;

  const moved = Math.hypot(nx - x, ny - y);
  const intended = Math.hypot(dx, dy);
  if (moved < intended * 0.35) {
    const slideX = resolveCircleObstacles(x + dx, y, radius, obstacles);
    const slideY = resolveCircleObstacles(x, y + dy, radius, obstacles);
    const movedX = Math.hypot(slideX.x - x, slideX.y - y);
    const movedY = Math.hypot(slideY.x - x, slideY.y - y);
    if (movedX > movedY && movedX > moved) {
      nx = slideX.x;
      ny = slideX.y;
    } else if (movedY > moved) {
      nx = slideY.x;
      ny = slideY.y;
    }
  }

  return { x: nx, y: ny };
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
  const corners = [
    { x: expanded.x, y: expanded.y },
    { x: expanded.x + expanded.w, y: expanded.y },
    { x: expanded.x + expanded.w, y: expanded.y + expanded.h },
    { x: expanded.x, y: expanded.y + expanded.h },
  ];

  let best: { x: number; y: number } | null = null;
  let bestScore = Infinity;

  for (const corner of corners) {
    if (segmentPathBlocked(x, y, corner.x, corner.y, margin, obstacles)) {
      continue;
    }
    const score =
      Math.hypot(corner.x - x, corner.y - y) + Math.hypot(goalX - corner.x, goalY - corner.y);
    if (score < bestScore) {
      bestScore = score;
      best = corner;
    }
  }

  return best;
}

function refineWithLookahead(
  x: number,
  y: number,
  angle: number,
  radius: number,
  obstacles: ObstacleRect[],
): number {
  const lookDist = radius + balance.ai.obstacleAvoidLookAheadPx;
  const lx = x + Math.cos(angle) * lookDist;
  const ly = y + Math.sin(angle) * lookDist;

  if (!circleOverlapsAnyObstacle(lx, ly, radius, obstacles)) {
    return angle;
  }

  const offsets = [0.4, -0.4, 0.75, -0.75, 1.1, -1.1, 1.5, -1.5];
  let bestAngle = angle;
  let bestScore = -Infinity;

  for (const offset of offsets) {
    const test = angle + offset;
    const tx = x + Math.cos(test) * lookDist;
    const ty = y + Math.sin(test) * lookDist;
    if (circleOverlapsAnyObstacle(tx, ty, radius, obstacles)) {
      continue;
    }
    const score = Math.cos(offset);
    if (score > bestScore) {
      bestScore = score;
      bestAngle = test;
    }
  }

  return bestAngle;
}

/** Угол движения с обходом препятствий к целевой точке. */
export function findNavigationAngle(
  x: number,
  y: number,
  goalX: number,
  goalY: number,
  radius: number,
  obstacles: ObstacleRect[],
): number {
  const direct = Math.atan2(goalY - y, goalX - x);
  const margin = radius + balance.ai.obstacleAvoidMarginPx;

  if (!segmentPathBlocked(x, y, goalX, goalY, margin, obstacles)) {
    return refineWithLookahead(x, y, direct, radius, obstacles);
  }

  const bypass = findBypassWaypoint(x, y, goalX, goalY, margin, obstacles);
  if (bypass) {
    const angle = Math.atan2(bypass.y - y, bypass.x - x);
    return refineWithLookahead(x, y, angle, radius, obstacles);
  }

  return refineWithLookahead(x, y, direct, radius, obstacles);
}
