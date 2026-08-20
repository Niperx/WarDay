import {
  balance,
  clampToOval,
  getHitboxRadius,
  getTurnRateRadPerSec,
  lerpAngle,
  moveTowardGoal,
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

  const step = speedPxPerSec * moveSpeedMul * dt;
  if (step <= 0.01) {
    unit.rotation = lerpAngle(unit.rotation, aimAngle, turnRate * dt);
    return;
  }

  const moved = moveTowardGoal(unit.x, unit.y, navGoalX, navGoalY, step, radius, obstacles);
  const clamped = clampToOval(moved.x, moved.y, arenaWidth, arenaHeight, radius);

  const navigating = moveSpeedMul > 0.28;
  const faceAngle = navigating ? moved.moveAngle : aimAngle;
  unit.rotation = lerpAngle(unit.rotation, faceAngle, turnRate * dt);

  unit.x = clamped.x;
  unit.y = clamped.y;
}
