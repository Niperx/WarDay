import {
  balance,
  clampToOval,
  findNavigationAngle,
  getHitboxRadius,
  getTurnRateRadPerSec,
  lerpAngle,
  moveWithObstacles,
  type ChassisId,
  type ObstacleRect,
} from '@warday/shared';
import type { UnitState } from '@warday/shared';

export function applySteeredMovement(
  unit: UnitState,
  navGoalX: number,
  navGoalY: number,
  aimAngle: number,
  speedPxPerSec: number,
  moveSpeedMul: number,
  dt: number,
  obstacles: ObstacleRect[],
  arenaWidth: number,
  arenaHeight: number,
): void {
  const chassisId = unit.chassisId as ChassisId;
  const radius = getHitboxRadius(chassisId);
  const turnRate = getTurnRateRadPerSec(chassisId);

  const navAngle = findNavigationAngle(
    unit.x,
    unit.y,
    navGoalX,
    navGoalY,
    radius,
    obstacles,
  );

  const moving = moveSpeedMul > 0.2;
  const faceAngle = moving ? navAngle : aimAngle;
  unit.rotation = lerpAngle(unit.rotation, faceAngle, turnRate * dt);

  const angleGap = Math.abs(
    Math.atan2(Math.sin(navAngle - unit.rotation), Math.cos(navAngle - unit.rotation)),
  );
  const faceFactor = Math.max(
    0,
    1 - angleGap / balance.ai.faceBeforeMoveAngleRad,
  );

  const step = speedPxPerSec * moveSpeedMul * faceFactor * dt;
  if (step <= 0.01) {
    return;
  }

  const dx = Math.cos(unit.rotation) * step;
  const dy = Math.sin(unit.rotation) * step;

  const moved = moveWithObstacles(unit.x, unit.y, dx, dy, radius, obstacles);
  const clamped = clampToOval(moved.x, moved.y, arenaWidth, arenaHeight, radius);

  unit.x = clamped.x;
  unit.y = clamped.y;
}
