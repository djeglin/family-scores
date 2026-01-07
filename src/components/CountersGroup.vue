<script setup>
import { onMounted, reactive, ref } from "vue";
import Counter from "./Counter.vue";

const error = ref(null);
const isLoading = ref(false);
const scores = reactive({
    dad: 0,
    mum: 0,
    david: 0,
    nic: 0,
});

onMounted(async () => {
    isLoading.value = true;
    try {
        const path = "/.netlify/functions/scores";
        const response = await fetch(path);
        if (!response.ok) throw new Error("Failed to fetch scores");
        const fetchedScores = await response.json();
        Object.keys(fetchedScores).forEach((key) => (scores[key] = Number(fetchedScores[key])));
    } catch (e) {
        error.value = e.message;
    } finally {
        isLoading.value = false;
    }
});

function handleUpdate(data) {
    const { name, score } = data;
    scores[name] = score;
}
</script>

<template>
    <div v-if="isLoading">Loading...</div>
    <div v-else-if="error">{{ error }}</div>
    <div v-else class="counters">
        <Counter
            v-for="key in Object.keys(scores)"
            :key="key"
            :name="key"
            :score="scores[key]"
            @update="handleUpdate"
        ></Counter>
    </div>
</template>

<style>
.counters {
    padding: 1rem;
    display: grid;
    grid-template-columns: repeat(auto-fit, minmax(300px, 1fr));
    gap: 1rem;
}
</style>
