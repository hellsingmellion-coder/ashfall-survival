// Shared gameplay constants used by the authoritative server and the client.
export const MAX_PLAYERS = 4;
export const TICK_HZ = 12;
export const WORLD_SIZE = 640;
export const WORLD_HALF = WORLD_SIZE / 2;
export const WATER_LEVEL = -0.6;
export const DAY_LENGTH = 600; // seconds for a full day/night cycle
export const START_TIME_OF_DAY = 0.33; // 0 = midnight, 0.5 = noon -> 0.33 ~ 8:00

export const PLAYER = {
  walk: 4.4,
  sprint: 7.6,
  crouch: 2.1,
  radius: 0.45,
  height: 1.8,
  reach: 2.8,
  interact: 3.4,
  maxSpeedTolerance: 1.7,
};

export const STATS = {
  maxHealth: 100,
  maxHunger: 100,
  maxThirst: 100,
  maxStamina: 100,
  maxTemp: 100,
  hungerRate: 0.19,
  thirstRate: 0.26,
  staminaDrain: 11,
  staminaRegen: 13,
  coldRate: 0.09,
  warmRate: 1.6,
  regenRate: 1.1,
};

export const NODE_RESPAWN = 90; // seconds until a harvested resource node returns
export const ENEMY_RESPAWN = 22;
export const DEATH_RESPAWN = 8;
export const MAX_EQUIP_DURABILITY_WARN = 0.2;
export const RECONNECT_GRACE = 90; // seconds a disconnected player keeps its slot
