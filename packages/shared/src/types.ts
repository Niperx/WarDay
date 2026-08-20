export type ChassisId = 'drone' | 'mech' | 'tank';
export type WeaponId = 'machinegun' | 'laser' | 'rockets' | 'plasma' | 'shotgun';
export type PersonalityId =
  | 'berserk'
  | 'hunter'
  | 'sniper'
  | 'tank'
  | 'coward'
  | 'kamikaze';

export type ClientRole = 'arena' | 'phone';

export interface PlayerBuild {
  name: string;
  chassisId: ChassisId;
  weaponId: WeaponId;
  personalityId: PersonalityId;
  color: string;
}

export interface JoinOptions {
  role: ClientRole;
  build?: PlayerBuild;
}

export type ServerMessageType = 'overload' | 'ult';

export interface ServerMessage {
  type: ServerMessageType;
}

export const DEFAULT_WS_PORT = 2567;
export const TICK_RATE_HZ = 30;

export const CHASSIS_VISUAL = {
  drone: { radius: 12, bodyColor: 0x1a1a2e },
  mech: { radius: 18, bodyColor: 0x1a1a2e },
  tank: { radius: 26, bodyColor: 0x1a1a2e },
} as const;

export function parseHexColor(hex: string): number {
  const cleaned = hex.replace('#', '');
  return Number.parseInt(cleaned, 16);
}
