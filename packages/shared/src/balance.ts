import balanceJson from '../balance.json';
import type { ChassisId } from './types.js';

export const balance = balanceJson;

export function getChassis(chassisId: ChassisId) {
  return balance.chassis[chassisId];
}

export function getMoveSpeedPxPerSec(chassisId: ChassisId): number {
  const chassis = getChassis(chassisId);
  return balance.meta.baseMoveSpeedPxPerSec * chassis.speedMultiplier;
}

export function getArenaSize() {
  return balance.meta.arena;
}

export function clampToOval(
  x: number,
  y: number,
  width: number,
  height: number,
  margin = 0,
): { x: number; y: number } {
  const cx = width / 2;
  const cy = height / 2;
  const rx = width / 2 - margin;
  const ry = height / 2 - margin;

  const dx = x - cx;
  const dy = y - cy;
  const normalized = (dx * dx) / (rx * rx) + (dy * dy) / (ry * ry);

  if (normalized <= 1) {
    return { x, y };
  }

  const scale = 1 / Math.sqrt(normalized);
  return { x: cx + dx * scale, y: cy + dy * scale };
}

export function randomOvalPoint(width: number, height: number, margin = 40): { x: number; y: number } {
  const cx = width / 2;
  const cy = height / 2;
  const rx = width / 2 - margin;
  const ry = height / 2 - margin;
  const angle = Math.random() * Math.PI * 2;
  const radius = Math.sqrt(Math.random());
  return {
    x: cx + Math.cos(angle) * rx * radius,
    y: cy + Math.sin(angle) * ry * radius,
  };
}
