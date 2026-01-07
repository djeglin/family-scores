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
        console.log(data);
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
