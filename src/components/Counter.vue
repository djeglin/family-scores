<script setup lang="ts">
import { computed, nextTick, ref, watch } from "vue";

type CounterProps = {
    playerId?: string;
    name: string;
    score: number;
    editableName?: boolean;
};

type UpdatePayload = {
    id: string;
    name: string;
    score: number;
};

const props = withDefaults(defineProps<CounterProps>(), {
    editableName: true,
});

const emit = defineEmits<{
    (e: "update", value: UpdatePayload): void;
}>();

const localName = ref(props.name);
const localScore = ref(props.score);
const isEditingName = ref(false);
const nameInput = ref<HTMLInputElement | null>(null);
const canEditName = computed(() => props.editableName !== false);

watch(
    () => props.name,
    (next) => {
        if (!isEditingName.value) {
            localName.value = next;
        }
    },
);

watch(
    () => props.score,
    (next) => {
        localScore.value = next;
    },
);

function increase() {
    return updateScore(localScore.value + 1);
}

function decrease() {
    return updateScore(localScore.value - 1);
}

function startEditingName() {
    if (!canEditName.value) {
        return;
    }

    isEditingName.value = true;
    nextTick(() => {
        nameInput.value?.focus();
        nameInput.value?.select();
    });
}

function cancelNameEdit() {
    isEditingName.value = false;
    localName.value = props.name;
}

async function commitName() {
    if (!canEditName.value) {
        return;
    }

    const sanitized = sanitizeName(localName.value, props.name);
    const previous = props.name;

    localName.value = sanitized;
    isEditingName.value = false;

    if (sanitized === previous) {
        return;
    }

    await sendUpdate({ name: sanitized });
}

async function updateScore(nextScore: number) {
    const normalized = sanitizeScore(nextScore);
    localScore.value = normalized;
    await sendUpdate({ score: normalized });
}

function sanitizeName(value: string, fallback: string) {
    const trimmed = value.trim();
    return trimmed.length > 0 ? trimmed : fallback;
}

function sanitizeScore(value: number) {
    if (!Number.isFinite(value)) {
        return 0;
    }

    return Math.trunc(value);
}

async function sendUpdate(payload: Partial<Omit<UpdatePayload, "id">>) {
    const identifier = props.playerId ?? props.name;
    const body: Record<string, unknown> = {
        id: identifier,
        ...payload,
    };

    if (body.name == null) {
        body.name = localName.value;
    }

    if (body.score == null) {
        body.score = localScore.value;
    }

    try {
        const path = "/.netlify/functions/scores";
        const response = await fetch(path, {
            method: "POST",
            headers: {
                "Content-Type": "application/json",
            },
            body: JSON.stringify(body),
        });

        if (!response.ok) {
            throw new Error(`Request failed with status ${response.status}`);
        }

        const result = await response.json();
        const player = result?.player ?? null;

        if (player && typeof player.name === "string") {
            localName.value = player.name;
        }

        if (player && typeof player.score === "number") {
            localScore.value = player.score;
        }

        emit("update", {
            id: player?.id ?? identifier,
            name: player?.name ?? localName.value,
            score: player?.score ?? localScore.value,
        });
    } catch (error) {
        console.error(error);
    }
}
</script>

<template>
    <div class="counter">
        <div class="heading">
            <input
                v-if="isEditingName"
                ref="nameInput"
                v-model="localName"
                class="counter-name-input"
                type="text"
                name="player-name"
                @blur="commitName"
                @keyup.enter="commitName"
                @keyup.esc="cancelNameEdit"
            />
            <button
                v-else-if="canEditName"
                class="name-button"
                type="button"
                @click="startEditingName"
            >
                {{ localName }}
            </button>
            <h2 v-else>{{ localName }}</h2>
        </div>
        <strong class="score">{{ localScore }}</strong>
        <div class="actions">
            <button class="down" type="button" @click="decrease">–</button>
            <button class="up" type="button" @click="increase">+</button>
        </div>
    </div>
</template>

<style>
.counter {
    text-align: center;
}

.heading {
    margin-bottom: 0.5rem;
    display: flex;
    justify-content: center;
    align-items: center;
}

.heading h2 {
    margin: 0;
    text-transform: capitalize;
}

.name-button {
    background: transparent;
    border: none;
    color: inherit;
    font-size: 1.5rem;
    padding: 0.25rem 0.5rem;
    text-transform: capitalize;
    cursor: pointer;
    transition: color 0.25s ease-out;
}

.name-button:hover {
    color: white;
}

.counter-name-input {
    font-size: 1.5rem;
    padding: 0.25rem 0.5rem;
    border: 2px solid white;
    background: transparent;
    color: inherit;
    text-align: center;
    text-transform: capitalize;
}

.score {
    display: grid;
    padding: 2rem;
    aspect-ratio: 16/9;
    background: white;
    color: var(--red);
    place-items: center;
    font-size: 3rem;
}

.actions {
    margin-top: 1rem;
}

.actions button {
    background: black;
    color: white;
    border: none;
    padding: 0.5rem 0.75rem;
    font-size: 1.5rem;
    transition: all 0.25s ease-out;
    cursor: pointer;
}

.actions button:hover {
    background: white;
    color: red;
}
</style>
