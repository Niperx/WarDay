import {
  type ChassisId,
  type PersonalityId,
  type PlayerBuild,
  type WeaponId,
  randomOvalPoint,
} from '@warday/shared';

const BOT_NAMES = ['Razor', 'Vortex', 'Pulse', 'Nova', 'Hex', 'Ion'];
const BOT_COLORS = ['#00f0ff', '#ff3366', '#a855f7', '#facc15', '#22c55e', '#fb923c'];
const CHASSIS: ChassisId[] = ['drone', 'mech', 'tank', 'drone', 'mech', 'tank'];
const WEAPONS: WeaponId[] = ['machinegun', 'laser', 'plasma', 'shotgun', 'rockets', 'machinegun'];
const PERSONALITIES: PersonalityId[] = [
  'berserk',
  'hunter',
  'sniper',
  'tank',
  'coward',
  'kamikaze',
];

export function createBotBuild(index: number): PlayerBuild {
  return {
    name: BOT_NAMES[index % BOT_NAMES.length],
    chassisId: CHASSIS[index % CHASSIS.length],
    weaponId: WEAPONS[index % WEAPONS.length],
    personalityId: PERSONALITIES[index % PERSONALITIES.length],
    color: BOT_COLORS[index % BOT_COLORS.length],
  };
}

export function botSessionId(index: number): string {
  return `bot-${index + 1}`;
}

export function randomBotSpawn(arenaWidth: number, arenaHeight: number) {
  return randomOvalPoint(arenaWidth, arenaHeight, 60);
}

export const BOT_COUNT = 6;
