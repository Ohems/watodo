<script setup lang="ts">
import DefaultTheme from 'vitepress/theme';
import HeroScreenshots from './HeroScreenshots.vue';

const { Layout } = DefaultTheme;
</script>

<template>
  <Layout>
    <template #home-hero-image>
      <HeroScreenshots />
    </template>
  </Layout>
</template>
