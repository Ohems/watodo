<script setup lang="ts">
import DefaultTheme from 'vitepress/theme';
// biome-ignore lint/correctness/noUnusedImports: used in the template below
import HeroScreenshots from './HeroScreenshots.vue';

// biome-ignore lint/correctness/noUnusedVariables: used in the template below
const { Layout } = DefaultTheme;
</script>

<template>
  <Layout>
    <template #home-hero-image>
      <HeroScreenshots />
    </template>
  </Layout>
</template>
