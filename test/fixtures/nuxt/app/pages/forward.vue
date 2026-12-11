<script setup lang="ts">
const { data } = await useFetch("/api/data", { headers: useRequestHeaders() });
</script>

<template>
  <main>{{ data?.marker }}</main>
</template>
