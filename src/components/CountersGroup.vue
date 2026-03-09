<script setup lang="ts">
import { computed, onMounted, onUnmounted, ref } from "vue";
import Pusher, { type Channel } from "pusher-js";
import Counter from "./Counter.vue";
import type { Player, PlayerEventPayload, Scoreboard } from "../lib/scoreboard";
import { isPlayer, isScoreboard } from "../lib/scoreboard";
import {
    createRealtimeClient,
    REALTIME_CHANNEL,
    REALTIME_PLAYER_EVENT,
    REALTIME_STATE_EVENT,
} from "../lib/realtime";

const scoreboardEndpoint = "/.netlify/functions/scores";

const isLoading = ref(true);
const error = ref<string | null>(null);
const players = ref<Player[]>([]);
const version = ref(0);
const updatedAt = ref<string | null>(null);

const isRealtimeAvailable = ref(false);
const isRealtimeConnected = ref(false);

const newPlayerName = ref("");
const newPlayerScore = ref<number | null>(null);
const isSavingPlayer = ref(false);
const isUpdatingBoard = ref(false);
const removeInProgress = ref<string | null>(null);

const playerCount = computed(() => players.value.length);
const hasPlayers = computed(() => playerCount.value > 0);
const boardBusy = computed(() => isSavingPlayer.value || isUpdatingBoard.value);
const updatedAtLabel = computed(() => {
    if (!updatedAt.value) {
        return null;
    }
    const parsed = new Date(updatedAt.value);
    if (Number.isNaN(parsed.getTime())) {
        return null;
    }
    return parsed.toLocaleTimeString([], { hour: "2-digit", minute: "2-digit", second: "2-digit" });
});

let realtimeClient: Pusher | null = null;
let realtimeChannel: Channel | null = null;

const handleConnectionEstablished = () => {
    isRealtimeAvailable.value = true;
    isRealtimeConnected.value = true;
};

const handleConnectionPending = () => {
    if (isRealtimeAvailable.value) {
        isRealtimeConnected.value = false;
    }
};

const handleConnectionClosed = () => {
    if (isRealtimeAvailable.value) {
        isRealtimeConnected.value = false;
    }
};

const onRealtimeState = (payload: unknown) => {
    handleRealtimeState(payload);
};

const onRealtimePlayer = (payload: unknown) => {
    handleRealtimePlayer(payload);
};

onMounted(() => {
    fetchScoreboard();
    setupRealtime();
});

onUnmounted(() => {
    teardownRealtime();
});

async function fetchScoreboard() {
    isLoading.value = true;
    error.value = null;
    try {
        const response = await fetch(scoreboardEndpoint);
        if (!response.ok) {
            throw new Error(`Failed to fetch scoreboard (status ${response.status})`);
        }
        const payload = await response.json();
        if (!isScoreboard(payload)) {
            throw new Error("Received malformed scoreboard payload.");
        }
        applyScoreboard(payload);
    } catch (err) {
        error.value = err instanceof Error ? err.message : String(err);
    } finally {
        isLoading.value = false;
    }
}

function applyScoreboard(scoreboard: Scoreboard) {
    players.value = scoreboard.players.map((player) => ({ ...player }));
    version.value = scoreboard.version;
    updatedAt.value = scoreboard.updatedAt;
    error.value = null;
}

function upsertPlayer(player: Player) {
    const next = [...players.value];
    const index = next.findIndex((existing) => existing.id === player.id);
    if (index >= 0) {
        next[index] = { ...next[index], ...player };
    } else {
        next.push({ ...player });
    }
    players.value = next;
    updatedAt.value = new Date().toISOString();
}

async function addPlayer() {
    const sanitizedName = sanitizeName(newPlayerName.value);
    if (!sanitizedName) {
        error.value = "Please enter a player name.";
        newPlayerName.value = "";
        return;
    }

    const normalizedScore = normalizeScore(newPlayerScore.value);

    isSavingPlayer.value = true;
    error.value = null;

    try {
        const response = await fetch(scoreboardEndpoint, {
            method: "POST",
            headers: {
                "Content-Type": "application/json",
            },
            body: JSON.stringify({
                name: sanitizedName,
                score: normalizedScore,
            }),
        });

        if (!response.ok) {
            throw new Error(`Failed to create player (status ${response.status})`);
        }

        const payload = await response.json();
        if (payload?.scoreboard && isScoreboard(payload.scoreboard)) {
            applyScoreboard(payload.scoreboard);
        } else {
            await fetchScoreboard();
        }

        newPlayerName.value = "";
        newPlayerScore.value = null;
    } catch (err) {
        error.value = err instanceof Error ? err.message : String(err);
    } finally {
        isSavingPlayer.value = false;
    }
}

async function removePlayer(playerId: string) {
    const nextPlayers = players.value.filter((player) => player.id !== playerId);
    if (nextPlayers.length === players.value.length) {
        return;
    }

    removeInProgress.value = playerId;
    const success = await persistPlayers(nextPlayers);
    if (!success) {
        removeInProgress.value = null;
        return;
    }
    removeInProgress.value = null;
}

async function persistPlayers(nextPlayers: Player[]): Promise<boolean> {
    isUpdatingBoard.value = true;
    error.value = null;

    try {
        const payload = nextPlayers.map((player) => ({
            id: player.id,
            name: player.name,
            score: player.score,
        }));

        const response = await fetch(scoreboardEndpoint, {
            method: "PUT",
            headers: {
                "Content-Type": "application/json",
            },
            body: JSON.stringify({ players: payload }),
        });

        if (!response.ok) {
            throw new Error(`Failed to persist scoreboard (status ${response.status})`);
        }

        const data = await response.json();
        if (!isScoreboard(data)) {
            throw new Error("Received malformed scoreboard response.");
        }

        applyScoreboard(data);
        return true;
    } catch (err) {
        error.value = err instanceof Error ? err.message : String(err);
        return false;
    } finally {
        isUpdatingBoard.value = false;
    }
}

function handleCounterUpdate(payload: { id: string; name: string; score: number }) {
    const next = [...players.value];
    const index = next.findIndex((player) => player.id === payload.id);
    if (index >= 0) {
        next[index] = { ...next[index], name: payload.name, score: payload.score };
    } else {
        next.push({ id: payload.id, name: payload.name, score: payload.score });
    }
    players.value = next;
    updatedAt.value = new Date().toISOString();
}

function setupRealtime() {
    teardownRealtime();

    try {
        const client = createRealtimeClient<Pusher>(
            (config) =>
                new Pusher(config.key, {
                    cluster: config.cluster,
                    forceTLS: true,
                }),
        );

        if (!client) {
            return;
        }

        realtimeClient = client;
        isRealtimeAvailable.value = true;

        client.connection.bind("connected", handleConnectionEstablished);
        client.connection.bind("connecting", handleConnectionPending);
        client.connection.bind("disconnected", handleConnectionClosed);
        client.connection.bind("unavailable", handleConnectionClosed);

        realtimeChannel = client.subscribe(REALTIME_CHANNEL);
        realtimeChannel.bind(REALTIME_STATE_EVENT, onRealtimeState);
        realtimeChannel.bind(REALTIME_PLAYER_EVENT, onRealtimePlayer);
        realtimeChannel.bind("pusher:subscription_error", handleConnectionClosed);
    } catch (err) {
        console.error("Realtime setup failed:", err);
    }
}

function teardownRealtime() {
    if (realtimeChannel) {
        realtimeChannel.unbind(REALTIME_STATE_EVENT, onRealtimeState);
        realtimeChannel.unbind(REALTIME_PLAYER_EVENT, onRealtimePlayer);
        realtimeChannel.unbind("pusher:subscription_error", handleConnectionClosed);
        realtimeChannel = null;
    }

    if (realtimeClient) {
        realtimeClient.connection.unbind("connected", handleConnectionEstablished);
        realtimeClient.connection.unbind("connecting", handleConnectionPending);
        realtimeClient.connection.unbind("disconnected", handleConnectionClosed);
        realtimeClient.connection.unbind("unavailable", handleConnectionClosed);
        realtimeClient.unsubscribe(REALTIME_CHANNEL);
        realtimeClient.disconnect();
        realtimeClient = null;
    }

    isRealtimeConnected.value = false;
}

function handleRealtimeState(payload: unknown) {
    if (isScoreboard(payload)) {
        applyScoreboard(payload);
    }
}

function handleRealtimePlayer(payload: unknown) {
    const data = payload as Partial<PlayerEventPayload> | null;
    if (!data) {
        return;
    }

    if (data.scoreboard && isScoreboard(data.scoreboard)) {
        applyScoreboard(data.scoreboard);
        return;
    }

    if (data.player && isPlayer(data.player)) {
        upsertPlayer(data.player);
    }
}

function sanitizeName(value: string): string | null {
    const trimmed = value.trim();
    return trimmed.length > 0 ? trimmed : null;
}

function normalizeScore(value: number | null): number {
    if (typeof value !== "number" || !Number.isFinite(value)) {
        return 0;
    }
    return Math.trunc(value);
}
</script>

<template>
    <section class="scoreboard">
        <header class="status-bar">
            <div class="status-message">
                <span v-if="isLoading">Loading…</span>
                <span v-else-if="error" class="error">{{ error }}</span>
                <template v-else>
                    <span>Players: {{ playerCount }}</span>
                    <span>Version: {{ version }}</span>
                    <span v-if="updatedAtLabel">Updated: {{ updatedAtLabel }}</span>
                </template>
            </div>
            <div
                v-if="isRealtimeAvailable"
                class="realtime-indicator"
                :class="{ connected: isRealtimeConnected }"
            >
                {{ isRealtimeConnected ? "Live" : "Offline" }}
            </div>
        </header>

        <form class="player-form" @submit.prevent="addPlayer" novalidate>
            <input
                v-model="newPlayerName"
                class="player-name-input"
                type="text"
                name="player-name"
                placeholder="Add player name"
                :disabled="boardBusy"
            />
            <input
                v-model.number="newPlayerScore"
                class="player-score-input"
                type="number"
                name="player-score"
                placeholder="Score (optional)"
                :disabled="boardBusy"
            />
            <button class="add-player-button" type="submit" :disabled="boardBusy">
                {{ isSavingPlayer ? "Adding…" : "Add player" }}
            </button>
        </form>

        <div v-if="!isLoading && !hasPlayers" class="empty-state">Add a player to get started.</div>

        <div v-else class="counters">
            <div v-for="player in players" :key="player.id" class="counter-wrapper">
                <Counter
                    :player-id="player.id"
                    :name="player.name"
                    :score="player.score"
                    @update="handleCounterUpdate"
                />
                <button
                    class="remove-player-button"
                    type="button"
                    :disabled="boardBusy"
                    @click="removePlayer(player.id)"
                >
                    {{ removeInProgress === player.id ? "Removing…" : "Remove" }}
                </button>
            </div>
        </div>
    </section>
</template>

<style>
.scoreboard {
    padding: 1rem;
    display: grid;
    gap: 1.5rem;
}

.status-bar {
    display: flex;
    justify-content: space-between;
    align-items: center;
    gap: 1rem;
    flex-wrap: wrap;
}

.status-message {
    display: flex;
    align-items: center;
    gap: 0.75rem;
    flex-wrap: wrap;
    font-weight: 600;
}

.status-message .error {
    color: #ffe082;
}

.realtime-indicator {
    border: 1px solid rgba(255, 255, 255, 0.5);
    border-radius: 999px;
    padding: 0.25rem 0.75rem;
    font-size: 0.75rem;
    text-transform: uppercase;
    letter-spacing: 0.05em;
    background: rgba(0, 0, 0, 0.2);
}

.realtime-indicator.connected {
    background: rgba(255, 255, 255, 0.2);
}

.player-form {
    display: flex;
    flex-wrap: wrap;
    gap: 0.5rem;
    align-items: center;
}

.player-form input {
    flex: 1 1 180px;
    padding: 0.5rem;
    border: 1px solid rgba(255, 255, 255, 0.75);
    background: transparent;
    color: inherit;
    font-size: 1rem;
}

.player-form input::placeholder {
    color: rgba(255, 255, 255, 0.65);
}

.player-form button {
    background: black;
    color: white;
    border: none;
    padding: 0.5rem 1rem;
    font-size: 1rem;
    cursor: pointer;
    transition: all 0.25s ease-out;
}

.player-form button:hover:not(:disabled) {
    background: white;
    color: red;
}

.player-form button:disabled,
.remove-player-button:disabled {
    opacity: 0.6;
    cursor: not-allowed;
}

.empty-state {
    text-align: center;
    font-style: italic;
    opacity: 0.85;
}

.counters {
    display: grid;
    grid-template-columns: repeat(auto-fit, minmax(300px, 1fr));
    gap: 1rem;
}

.counter-wrapper {
    display: grid;
    gap: 0.5rem;
    align-content: start;
    padding: 1rem;
    background: rgba(0, 0, 0, 0.2);
    border: 1px solid rgba(255, 255, 255, 0.2);
}

.remove-player-button {
    background: transparent;
    color: inherit;
    border: 1px solid rgba(255, 255, 255, 0.5);
    padding: 0.25rem 0.5rem;
    font-size: 0.9rem;
    cursor: pointer;
    transition: all 0.25s ease-out;
}

.remove-player-button:hover:not(:disabled) {
    background: white;
    color: red;
}
</style>
