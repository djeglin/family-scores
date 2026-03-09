import { getStore } from "@netlify/blobs";
import type { Context } from "@netlify/functions";
import Pusher from "pusher";
import { randomUUID } from "crypto";

type Player = { id: string; name: string; score: number };
type Scoreboard = { players: Player[]; version: number; updatedAt: string };

class InputError extends Error {
  status: number;

  constructor(message: string, status = 400) {
    super(message);
    this.status = status;
  }
}

const store = getStore({ name: "scores", consistency: "strong" });

const responseHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "Content-Type, Authorization",
  "Access-Control-Allow-Methods": "GET, POST, PUT, DELETE, OPTIONS",
  "Content-Type": "application/json",
};

const REALTIME_CHANNEL = "scores";
const REALTIME_STATE_EVENT = "scoreboard:state";
const REALTIME_PLAYER_EVENT = "scoreboard:player";

const DEFAULT_PLAYERS: Player[] = [
  { id: "dad", name: "Dad", score: 0 },
  { id: "mum", name: "Mum", score: 0 },
  { id: "david", name: "David", score: 0 },
  { id: "nic", name: "Nic", score: 0 },
];

let hasLoggedRealtimeWarning = false;
const realtime = createPusher();

export default async (req: Request, _context: Context) => {
  const method = req.method?.toUpperCase();

  if (method === "OPTIONS") {
    return new Response(null, { status: 204, headers: responseHeaders });
  }

  try {
    switch (method) {
      case "GET": {
        const scoreboard = await handleGet();
        return json(scoreboard);
      }
      case "POST": {
        const body = await readBody(req);
        const result = await handlePost(body);
        return json(result, result.created ? 201 : 200);
      }
      case "PUT": {
        const body = await readBody(req);
        const scoreboard = await handlePut(body);
        return json(scoreboard);
      }
      case "DELETE": {
        const scoreboard = await handleDelete();
        return json(scoreboard);
      }
      default:
        return json({ error: "Method not allowed" }, 405);
    }
  } catch (error) {
    if (error instanceof InputError) {
      return json({ error: error.message }, error.status);
    }

    console.error("Scores function error:", error);
    return json({ error: "Server error" }, 500);
  }
};

async function handleGet(): Promise<Scoreboard> {
  return getOrInitializeScoreboard();
}

async function handlePost(
  body: unknown,
): Promise<{ player: Player | null; scoreboard: Scoreboard; created: boolean }> {
  if (!isRecord(body)) {
    throw new InputError("Body must be a JSON object.");
  }

  const scoreboard = await getOrInitializeScoreboard();

  const idCandidate = isNonEmptyString(body.id) ? body.id.trim() : undefined;
  const nameCandidate = body.name;
  const scoreCandidate = (body as Record<string, unknown>).score;
  const deltaCandidate = (body as Record<string, unknown>).delta;

  let player = idCandidate ? scoreboard.players.find((item) => item.id === idCandidate) : undefined;

  if (!player && typeof nameCandidate === "string") {
    const normalizedName = sanitizeName(nameCandidate);
    player = scoreboard.players.find(
      (item) => item.name.toLowerCase() === normalizedName.toLowerCase(),
    );
  }

  const isNewPlayer = !player;

  if (!player) {
    const fallbackName =
      typeof nameCandidate === "string" ? nameCandidate : `Player ${scoreboard.players.length + 1}`;
    const newPlayer = sanitizePlayer(
      {
        id: idCandidate,
        name: fallbackName,
        score: scoreCandidate,
      },
      fallbackName,
    );
    scoreboard.players = [...scoreboard.players, newPlayer];
    player = newPlayer;
  } else {
    if (nameCandidate !== undefined) {
      player.name = sanitizeName(nameCandidate, player.name);
    }

    if (scoreCandidate !== undefined) {
      player.score = sanitizeScore(scoreCandidate, player.score);
    } else if (deltaCandidate !== undefined) {
      const deltaValue = toFiniteNumber(deltaCandidate);
      if (deltaValue !== null) {
        player.score = sanitizeScore(player.score + deltaValue, player.score);
      }
    }
  }

  const savedScoreboard = await saveScoreboard(scoreboard);
  const updatedPlayer = player
    ? (savedScoreboard.players.find((item) => item.id === player?.id) ?? null)
    : null;

  await broadcast(REALTIME_PLAYER_EVENT, {
    player: updatedPlayer,
    scoreboard: savedScoreboard,
    created: isNewPlayer,
  });

  return {
    player: updatedPlayer,
    scoreboard: savedScoreboard,
    created: isNewPlayer,
  };
}

async function handlePut(body: unknown): Promise<Scoreboard> {
  if (!isRecord(body) || !Array.isArray(body.players)) {
    throw new InputError("Body must include a players array.");
  }

  const current = await getOrInitializeScoreboard();
  const inputPlayers = body.players;

  const sanitizedPlayers = inputPlayers.map((player, index) =>
    sanitizePlayer(player, `Player ${index + 1}`),
  );

  const nextScoreboard: Scoreboard = {
    players: sanitizedPlayers,
    version: current.version,
    updatedAt: current.updatedAt,
  };

  const savedScoreboard = await saveScoreboard(nextScoreboard);
  await broadcast(REALTIME_STATE_EVENT, savedScoreboard);

  return savedScoreboard;
}

async function handleDelete(): Promise<Scoreboard> {
  const scoreboard = await getOrInitializeScoreboard();
  const resetPlayers = scoreboard.players.map((player) => ({
    ...player,
    score: 0,
  }));

  const nextScoreboard: Scoreboard = {
    players: resetPlayers,
    version: scoreboard.version,
    updatedAt: scoreboard.updatedAt,
  };

  const savedScoreboard = await saveScoreboard(nextScoreboard);
  await broadcast(REALTIME_STATE_EVENT, savedScoreboard);

  return savedScoreboard;
}

async function getOrInitializeScoreboard(): Promise<Scoreboard> {
  const raw = await store.get("scoreboard");
  const parsed = parseScoreboard(raw);

  if (parsed) {
    return parsed;
  }

  const legacy = await readLegacyScoreboard();
  if (legacy) {
    return saveScoreboard(legacy, { bumpVersion: false });
  }

  const created = createDefaultScoreboard();
  return saveScoreboard(created, { bumpVersion: false });
}

async function saveScoreboard(
  scoreboard: Scoreboard,
  options: { bumpVersion?: boolean } = {},
): Promise<Scoreboard> {
  const baseVersion = Number.isFinite(scoreboard.version) ? scoreboard.version : 0;
  const normalized: Player[] = [];
  const seen = new Set<string>();

  scoreboard.players.forEach((entry, index) => {
    const sanitized = sanitizePlayer(entry, `Player ${index + 1}`);
    if (seen.has(sanitized.id)) {
      return;
    }
    seen.add(sanitized.id);
    normalized.push(sanitized);
  });

  const nextScoreboard: Scoreboard = {
    players: normalized,
    version: options.bumpVersion === false ? baseVersion : baseVersion + 1,
    updatedAt: new Date().toISOString(),
  };

  await store.set("scoreboard", JSON.stringify(nextScoreboard));
  return nextScoreboard;
}

function parseScoreboard(raw: unknown): Scoreboard | null {
  if (typeof raw !== "string" || raw.length === 0) {
    return null;
  }

  try {
    const data = JSON.parse(raw);

    if (!isRecord(data) || !Array.isArray(data.players)) {
      return null;
    }

    const players = data.players.map((player, index) =>
      sanitizePlayer(player, `Player ${index + 1}`),
    );

    const versionCandidate =
      typeof data.version === "number"
        ? data.version
        : typeof data.version === "string"
          ? Number(data.version)
          : NaN;

    const version = Number.isFinite(versionCandidate) ? versionCandidate : 1;

    const updatedAt =
      typeof data.updatedAt === "string" && data.updatedAt.length > 0
        ? data.updatedAt
        : new Date().toISOString();

    return {
      players,
      version,
      updatedAt,
    };
  } catch (error) {
    console.error("Failed to parse scoreboard from store:", error);
    return null;
  }
}

async function readLegacyScoreboard(): Promise<Scoreboard | null> {
  const keys = DEFAULT_PLAYERS.map((player) => player.id);
  const values = await Promise.all(keys.map((key) => store.get(key)));

  if (values.every((value) => value == null)) {
    return null;
  }

  const players = keys.map((key, index) => {
    const fallback = DEFAULT_PLAYERS[index];
    const name = fallback?.name ?? key;
    const score = values[index];
    return sanitizePlayer(
      {
        id: key,
        name,
        score,
      },
      name,
    );
  });

  return {
    players,
    version: 1,
    updatedAt: new Date().toISOString(),
  };
}

function createDefaultScoreboard(): Scoreboard {
  return {
    players: DEFAULT_PLAYERS.map((player) => ({ ...player })),
    version: 1,
    updatedAt: new Date().toISOString(),
  };
}

function sanitizePlayer(input: unknown, fallbackName: string): Player {
  const record = isRecord(input) ? input : {};
  const idCandidate = isNonEmptyString(record.id) ? record.id.trim() : undefined;
  const name = sanitizeName(record.name, fallbackName);
  const score = sanitizeScore(record.score, 0);

  return {
    id: idCandidate ?? generateId(),
    name,
    score,
  };
}

function sanitizeScore(value: unknown, fallback = 0): number {
  const numeric = toFiniteNumber(value);
  if (numeric === null) {
    return fallback;
  }
  return Math.trunc(numeric);
}

function sanitizeName(value: unknown, fallback = "Player"): string {
  if (typeof value === "string") {
    const trimmed = value.trim();
    if (trimmed.length > 0) {
      return trimmed;
    }
  }
  return fallback;
}

function toFiniteNumber(value: unknown): number | null {
  const numeric =
    typeof value === "number" ? value : typeof value === "string" ? Number(value) : NaN;

  if (!Number.isFinite(numeric)) {
    return null;
  }

  return numeric;
}

function isRecord(value: unknown): value is Record<string, any> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function isNonEmptyString(value: unknown): value is string {
  return typeof value === "string" && value.trim().length > 0;
}

function generateId(): string {
  try {
    return randomUUID();
  } catch {
    return Math.random().toString(36).slice(2, 10);
  }
}

async function broadcast(event: string, payload: unknown) {
  if (!realtime) {
    return;
  }

  try {
    await realtime.trigger(REALTIME_CHANNEL, event, payload);
  } catch (error) {
    console.error("Realtime broadcast failed:", error);
  }
}

function createPusher(): Pusher | null {
  const appId = process.env.PUSHER_APP_ID;
  const key = process.env.PUSHER_KEY;
  const secret = process.env.PUSHER_SECRET;
  const cluster = process.env.PUSHER_CLUSTER;

  if (!appId || !key || !secret || !cluster) {
    if (!hasLoggedRealtimeWarning) {
      hasLoggedRealtimeWarning = true;
      console.warn("Pusher configuration missing. Real-time broadcasting is disabled.");
    }
    return null;
  }

  return new Pusher({
    appId,
    key,
    secret,
    cluster,
    useTLS: true,
  });
}

async function readBody(req: Request): Promise<unknown> {
  const raw = await req.text();
  if (!raw) {
    return {};
  }

  try {
    return JSON.parse(raw);
  } catch {
    throw new InputError("Invalid JSON body.");
  }
}

function json(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body ?? null), {
    status,
    headers: responseHeaders,
  });
}
