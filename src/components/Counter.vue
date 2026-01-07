<script setup lang="ts">
import { ref } from "vue";
const { name, score } = defineProps<{
    name?: string;
    score?: number;
}>();
const emit = defineEmits<{
    (e: "update", value: any): void;
}>();

function increase() {
    return update({ name, score: score + 1 });
}

function decrease() {
    return update({ name, score: score - 1 });
}

async function update(data) {
    try {
        const path = "/.netlify/functions/scores";
        const response = await fetch(path, {
            method: "POST",
            headers: {
                "Content-Type": "application/json",
            },
            body: JSON.stringify(data),
        });
        if (!response.ok) throw new Error(JSON.stringify(response));
        emit("update", data);
    } catch (e) {
        console.error(e);
    }
}
</script>

<template>
    <div>
        <h2>{{ name }}</h2>
        <strong>{{ score }}</strong>
        <div class="actions">
            <button class="down" @click="decrease">–</button>
            <button class="up" @click="increase">+</button>
        </div>
    </div>
</template>

<style>
div {
    text-align: center;
}

h2 {
    text-transform: capitalize;
}

strong {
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

button {
    background: black;
    color: white;
    border: none;
    padding: 0.5rem 0.75rem;
    font-size: 1.5rem;
    transition: all 0.25s ease-out;

    &:hover {
        background: white;
        color: red;
    }
}
</style>
