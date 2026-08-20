import { Schema, type, MapSchema } from '@colyseus/schema';

export class UnitState extends Schema {
  @type('string') sessionId = '';
  @type('string') name = '';
  @type('string') chassisId = 'mech';
  @type('string') weaponId = 'machinegun';
  @type('string') personalityId = 'berserk';
  @type('string') color = '#00f0ff';
  @type('number') x = 0;
  @type('number') y = 0;
  @type('number') rotation = 0;
  @type('number') hp = 120;
  @type('number') maxHp = 120;
  @type('number') kills = 0;
  @type('number') streak = 0;
  @type('boolean') alive = true;
  @type('boolean') overloaded = false;
  @type('number') respawnInSec = 0;
  @type('number') lastFireAt = 0;
  @type('string') aiMood = '';
}

export class ArenaState extends Schema {
  @type('number') arenaWidth = 1800;
  @type('number') arenaHeight = 1000;
  @type('number') onlineCount = 0;
  @type('number') aliveCount = 0;
  @type({ map: UnitState }) units = new MapSchema<UnitState>();
}
