<script setup lang="ts">
// the latest released version, above the hero title; the value comes from config.ts at build time
const version = __YUHWA_VERSION__;
</script>

<template>
  <a class="hero-version" href="https://www.npmjs.com/package/yuhwa" target="_blank" rel="noopener"> v{{ version }} </a>
</template>
