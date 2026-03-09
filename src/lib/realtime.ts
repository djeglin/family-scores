const PUBLIC_KEY = "PUBLIC_PUSHER_KEY";
const PUBLIC_CLUSTER = "PUBLIC_PUSHER_CLUSTER";

export const REALTIME_CHANNEL = "scores";
export const REALTIME_STATE_EVENT = "scoreboard:state";
export const REALTIME_PLAYER_EVENT = "scoreboard:player";

export type RealtimeConfig = {
  key: string;
  cluster: string;
  channel: string;
  stateEvent: string;
  playerEvent: string;
};

export function getRealtimeConfig(): RealtimeConfig | null {
  const key = readEnv(PUBLIC_KEY);
  const cluster = readEnv(PUBLIC_CLUSTER);

  if (!key || !cluster) {
    return null;
  }

  return {
    key,
    cluster,
    channel: REALTIME_CHANNEL,
    stateEvent: REALTIME_STATE_EVENT,
    playerEvent: REALTIME_PLAYER_EVENT,
  };
}

export function isRealtimeEnabled(): boolean {
  return Boolean(readEnv(PUBLIC_KEY) && readEnv(PUBLIC_CLUSTER));
}

export type RealtimeClientFactory<TClient> = (config: RealtimeConfig) => TClient;

export function createRealtimeClient<TClient>(
  factory: RealtimeClientFactory<TClient>,
): TClient | null {
  const config = getRealtimeConfig();
  if (!config) {
    return null;
  }

  return factory(config);
}

function readEnv(name: string): string | null {
  const value = import.meta.env?.[name];
  if (typeof value !== "string") {
    return null;
  }

  const trimmed = value.trim();
  return trimmed.length > 0 ? trimmed : null;
}
