export type PlayerId = string;

export type Player = {
  id: PlayerId;
  name: string;
  score: number;
};

export type Scoreboard = {
  players: Player[];
  version: number;
  updatedAt: string;
};

export type PlayerMutation = {
  id?: PlayerId;
  name?: string;
  score?: number;
  delta?: number;
};

export type ScoreboardMutation = {
  players: PlayerMutation[];
};

export type ScoreboardStatePayload = {
  scoreboard: Scoreboard;
};

export type PlayerEventPayload = {
  player: Player | null;
  scoreboard: Scoreboard;
  created: boolean;
};

export function isPlayer(input: unknown): input is Player {
  if (typeof input !== "object" || input === null) {
    return false;
  }

  const record = input as Record<string, unknown>;
  return (
    typeof record.id === "string" &&
    typeof record.name === "string" &&
    typeof record.score === "number"
  );
}

export function isScoreboard(input: unknown): input is Scoreboard {
  if (typeof input !== "object" || input === null) {
    return false;
  }

  const record = input as Record<string, unknown>;
  if (!Array.isArray(record.players) || typeof record.version !== "number") {
    return false;
  }

  if (typeof record.updatedAt !== "string" || record.updatedAt.length === 0) {
    return false;
  }

  return record.players.every(isPlayer);
}
